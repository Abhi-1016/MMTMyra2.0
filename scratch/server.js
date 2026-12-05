// scratch/server.js - Group Trip Orchestrator Backend & Static Server
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getLlmConfig, getPublicLlmStatus, loadEnvFile } from '../backend/env.js';
import { handleAgentRequest } from '../backend/agent-handler.js';
import { governanceStore } from '../backend/governance-store.js';
import { getAuditLogs, getInteractionLogs, redactSensitiveData } from '../backend/logger.js';

loadEnvFile();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const PORT = parseInt(process.env.PORT || '8080', 10) || 8080;
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB payload cap

// Lightweight per-IP rate limiter for /agent endpoint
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

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jsonl': 'application/x-ndjson; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.webp': 'image/webp'
};

function sendJson(res, statusCode, data) {
  const json = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(json);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let totalBytes = 0;
    const chunks = [];
    req.on('data', chunk => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Payload too large (max 1MB)'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON request body'), { statusCode: 400 }));
      }
    });
    req.on('error', err => reject(err));
  });
}

export function createAppServer() {
  return http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Correlation-Id');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const reqUrl = new URL(req.url, `http://localhost:${PORT}`);
    const reqPath = reqUrl.pathname;

    // 1. Health & LLM capability endpoint (never exposes API keys)
    if (req.method === 'GET' && reqPath === '/api/health') {
      return sendJson(res, 200, {
        status: 'ok',
        product: 'Group Trip Orchestrator',
        llm: getPublicLlmStatus(),
        governance: governanceStore.getPublicState(),
        timestamp: new Date().toISOString()
      });
    }

    // 2. Mandatory Multi-Agent LLM Endpoint: POST /agent
    if (req.method === 'POST' && reqPath === '/agent') {
      const clientIp = req.socket?.remoteAddress || 'local';
      if (!checkRateLimit(clientIp)) {
        return sendJson(res, 429, { error: 'Rate limit exceeded. Please wait before retrying.' });
      }
      try {
        const body = await readJsonBody(req);
        const result = await handleAgentRequest(body);
        return sendJson(res, result.statusCode, result.payload);
      } catch (err) {
        return sendJson(res, err.statusCode || 500, { error: err.message });
      }
    }

    // 3. Authoritative Governance Endpoints
    if (req.method === 'GET' && reqPath === '/api/governance/state') {
      return sendJson(res, 200, governanceStore.getPublicState());
    }

    if (req.method === 'POST' && reqPath === '/api/governance/kill-switch') {
      try {
        const body = await readJsonBody(req);
        const result = governanceStore.setKillSwitch(body);
        return sendJson(res, result.ok ? 200 : result.statusCode, result);
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
      }
    }

    if (req.method === 'POST' && reqPath === '/api/governance/approve') {
      try {
        const body = await readJsonBody(req);
        const result = governanceStore.recordApproval(body);
        return sendJson(res, result.ok ? 200 : result.statusCode, result);
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
      }
    }

    if (req.method === 'POST' && reqPath === '/api/governance/execute') {
      try {
        const body = await readJsonBody(req);
        const result = governanceStore.executeGuardedAction(body);
        return sendJson(res, result.ok ? 200 : result.statusCode, result);
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
      }
    }

    if (req.method === 'POST' && reqPath === '/api/governance/bump-version') {
      try {
        const body = await readJsonBody(req);
        const version = governanceStore.bumpProposalVersion(body || {});
        return sendJson(res, 200, { ok: true, proposalVersion: version, state: governanceStore.getPublicState() });
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
      }
    }

    if (req.method === 'POST' && reqPath === '/api/governance/reset') {
      try {
        const body = await readJsonBody(req);
        const state = governanceStore.reset(body || {});
        return sendJson(res, 200, { ok: true, state });
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
      }
    }

    // 4. Audit & Interaction Log Endpoints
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

    // 5. Static Frontend File Serving (blocks .env and logs/ direct access)
    let staticPath = reqPath === '/' || reqPath === '' ? '/index.html' : reqPath;
    if (staticPath.startsWith('/.env') || staticPath.startsWith('/logs')) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('403 Forbidden');
      return;
    }

    const safePath = path.normalize(staticPath).replace(/^(\.\.[/\\])+/, '');
    const filePath = path.join(rootDir, safePath);
    if (!filePath.startsWith(rootDir)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('403 Forbidden');
      return;
    }

    fs.stat(filePath, (err, stats) => {
      if (err || !stats.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end(`404 Not Found: ${reqPath}`);
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';

      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': stats.size,
        'Cache-Control': 'no-cache'
      });

      fs.createReadStream(filePath).pipe(res);
    });
  });
}

// Start server only when executed directly
const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const cfg = getLlmConfig();
  const server = createAppServer();
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Group Trip Orchestrator Server running at:`);
    console.log(`   Local:   http://localhost:${PORT}/index.html`);
    console.log(`   Health:  http://localhost:${PORT}/api/health`);
    console.log(`   LLM:     ${cfg.configured ? `LIVE (${cfg.provider} / ${cfg.model})` : 'SIMULATION MODE (LLM_API_KEY not set)'}`);
  });
}
