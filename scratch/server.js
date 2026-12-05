// scratch/server.js - Unified HTTP server for Group Trip Orchestrator.
// Serves the static frontend, the authoritative server-side governance API (server/app.js),
// and the Ajv-validated multi-provider /agent + /api/governance/* endpoints (backend/*).
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadEnv } from '../server/env.js';
import { createApp } from '../server/app.js';
import { createProviderFromEnv } from '../server/llm-provider.js';
import { getLlmConfig, getPublicLlmStatus, loadEnvFile } from '../backend/env.js';
import { handleAgentRequest } from '../backend/agent-handler.js';
import { governanceStore } from '../backend/governance-store.js';
import { getAuditLogs, getInteractionLogs, redactSensitiveData } from '../backend/logger.js';

const __filename = fileURLToPath(import.meta.url);
const rootDir = path.resolve(path.dirname(__filename), '..');
loadEnv(path.join(rootDir, '.env'));
loadEnvFile();

const PORT = Number(process.env.PORT) || 8080;
const MAX_BODY_BYTES = 1024 * 1024;
const rateBuckets = new Map();

function checkRateLimit(ip, limit = 60, windowMs = 60000) {
  const now = Date.now();
  const bucket = rateBuckets.get(ip) || { count: 0, resetAt: now + windowMs };
  if (now > bucket.resetAt) {
    bucket.count = 0;
    bucket.resetAt = now + windowMs;
  }
  bucket.count += 1;
  rateBuckets.set(ip, bucket);
  return bucket.count <= limit;
}

function sendJson(res, statusCode, data) {
  if (res.headersSent) return;
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(data));
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    let totalBytes = 0;
    const chunks = [];
    req.on('data', chunk => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', err => reject(err));
  });
}

export function createAppServer(options = {}) {
  let llm = options.llm ?? null;
  if (!llm) {
    try { llm = createProviderFromEnv(process.env); } catch (err) { console.error(`⚠️  LLM provider not started: ${err.message}`); }
  }
  const app = createApp({
    rootDir,
    llm,
    llmInfo: { provider: process.env.LLM_PROVIDER || 'gemini', model: process.env.LLM_MODEL || 'gemini-3.5-flash-lite' },
    persist: options.persist ?? true
  });

  return http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Correlation-Id, X-Actor-Id');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const reqUrl = new URL(req.url, `http://localhost:${PORT}`);
    const reqPath = reqUrl.pathname;

    // Unified Health Endpoint (satisfies both server/app.js and backend/env.js consumers)
    if (req.method === 'GET' && reqPath === '/api/health') {
      return sendJson(res, 200, {
        ...app.health(),
        llm: getPublicLlmStatus(),
        governance: governanceStore.getPublicState(),
        timestamp: new Date().toISOString()
      });
    }

    // Backend Governance & Export Endpoints
    if (req.method === 'GET' && reqPath === '/api/governance/state') {
      return sendJson(res, 200, governanceStore.getPublicState());
    }

    if (req.method === 'POST' && reqPath.startsWith('/api/governance/')) {
      try {
        const raw = await readRawBody(req);
        const body = raw ? JSON.parse(raw) : {};
        if (reqPath === '/api/governance/kill-switch') {
          const result = governanceStore.setKillSwitch(body);
          return sendJson(res, result.ok ? 200 : result.statusCode, result);
        }
        if (reqPath === '/api/governance/approve') {
          const result = governanceStore.recordApproval(body);
          return sendJson(res, result.ok ? 200 : result.statusCode, result);
        }
        if (reqPath === '/api/governance/execute') {
          const result = governanceStore.executeGuardedAction(body);
          return sendJson(res, result.ok ? 200 : result.statusCode, result);
        }
        if (reqPath === '/api/governance/bump-version') {
          const version = governanceStore.bumpProposalVersion(body || {});
          return sendJson(res, 200, { ok: true, proposalVersion: version, state: governanceStore.getPublicState() });
        }
        if (reqPath === '/api/governance/reset') {
          const state = governanceStore.reset(body || {});
          return sendJson(res, 200, { ok: true, state });
        }
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
      }
    }

    if (req.method === 'GET' && reqPath === '/api/audit-log') {
      const limit = Math.min(500, parseInt(reqUrl.searchParams.get('limit') || '200', 10) || 200);
      return sendJson(res, 200, { entries: getAuditLogs(limit) });
    }

    if (req.method === 'GET' && reqPath === '/api/logs/export') {
      const interactions = getInteractionLogs(500);
      const audits = getAuditLogs(500);
      return sendJson(res, 200, redactSensitiveData({
        exportedAt: new Date().toISOString(),
        product: 'Group Trip Orchestrator',
        interactionCount: interactions.length,
        auditCount: audits.length,
        interactions,
        audits
      }));
    }

    // Dual-Contract POST /agent Router:
    // - Structured Agentic Backend Contract ({ agentName, taskType, ... }) -> backend/agent-handler.js
    // - Command-Dispatched Engine Contract ({ agent, task, expectedPlanVersion }) -> server/app.js
    if (req.method === 'POST' && reqPath === '/agent') {
      try {
        const raw = await readRawBody(req);
        let parsed = {};
        try { parsed = raw ? JSON.parse(raw) : {}; }
        catch { return sendJson(res, 400, { ok: false, error: 'Malformed JSON body' }); }

        if (parsed.agentName || parsed.taskType) {
          const clientIp = req.socket?.remoteAddress || 'local';
          if (!checkRateLimit(clientIp)) {
            return sendJson(res, 429, { error: 'Rate limit exceeded. Please wait before retrying.' });
          }
          const result = await handleAgentRequest(parsed);
          return sendJson(res, result.statusCode, result.payload);
        }

        // Replay buffered JSON body through a synthetic stream for app.handle
        const { Readable } = await import('stream');
        const shim = Readable.from([Buffer.from(raw, 'utf8')]);
        shim.url = req.url;
        shim.method = req.method;
        shim.headers = req.headers;
        shim.socket = req.socket;
        return app.handle(shim, res);
      } catch (err) {
        return sendJson(res, err.statusCode || 500, { ok: false, error: err.message });
      }
    }

    // Block direct static access to backend/ alongside server/, .env, logs/, data/runtime/
    if (reqPath.startsWith('/backend/') || reqPath.startsWith('/.env') || reqPath.startsWith('/logs')) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('404 Not Found');
      return;
    }

    // All remaining routes (/api/state, /api/command, /api/trace, /api/audit, /api/monitoring, static files)
    return app.handle(req, res);
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const cfg = getLlmConfig();
  const server = createAppServer();
  server.listen(PORT, '0.0.0.0', () => {
    console.log('🚀 Group Trip Orchestrator server running at:');
    console.log(`   Local:   http://localhost:${PORT}/index.html`);
    console.log(`   Health:  http://localhost:${PORT}/api/health`);
    console.log(`   Mode:    ${cfg.configured ? `LIVE LLM (${cfg.provider} / ${cfg.model})` : 'Simulation Mode — Live LLM inference unavailable'}`);
  });
}
