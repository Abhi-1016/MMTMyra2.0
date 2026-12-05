// server/app.js - Backend for the Group Trip Orchestrator: static files + governed agent API.
// The governance engine here is authoritative: every approval, payment and booking is authorised server-side.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { GovernanceEngine } from '../js/agentic/governance-engine.js';
import { Orchestrator, AGENT_SPECS } from '../js/agentic/agents.js';
import { POLICY } from '../js/agentic/policy.js';
import { createJsonlLogger } from './logger.js';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.webp': 'image/webp', '.md': 'text/markdown; charset=utf-8' };
const BLOCKED = [/^\/\.env/, /^\/logs\//, /^\/data\/runtime\//, /^\/\.git\//, /^\/server\//, /^\/backend\//, /^\/node_modules\//];
const MAX_BODY = 64 * 1024;

const AGENT_ROUTES = {
  'preference:analyse': 'RUN_PREFERENCE_ANALYSIS', 'consensus:score': 'RUN_CONSENSUS', 'consensus:close_vote': 'CLOSE_VOTE',
  'scheduler:synthesize_dates': 'SYNTHESIZE_DATES', 'support:trigger_disruption': 'TRIGGER_DISRUPTION', 'booking:execute': 'EXECUTE_BOOKING',
  'payment:approve_share': 'APPROVE_PAYMENT_SHARE'
};

export function createApp({ rootDir, llm = null, llmInfo = {}, dataDir, logDir, signingSecret, clock, persist = true } = {}) {
  dataDir = dataDir || path.join(rootDir, 'data', 'runtime');
  logDir = logDir || path.join(rootDir, 'logs');
  fs.mkdirSync(dataDir, { recursive: true });
  const secret = signingSecret || loadOrCreateSecret(path.join(dataDir, 'signing.key'));
  const signer = {
    kind: 'hmac-sha256',
    sign: (payload) => crypto.createHmac('sha256', secret).update(payload).digest('hex'),
    verify: (payload, sig) => typeof sig === 'string' && sig.length === 64 && crypto.timingSafeEqual(Buffer.from(sig, 'hex'), crypto.createHmac('sha256', secret).update(payload).digest())
  };
  const engine = new GovernanceEngine({ signer, mode: llm ? 'live' : 'simulation', clock: clock || (() => Date.now()) });
  const statePath = path.join(dataDir, 'state.json');
  if (persist && fs.existsSync(statePath)) {
    try { engine.load(JSON.parse(fs.readFileSync(statePath, 'utf8'))); } catch { /* corrupted state: start fresh */ }
  }
  const auditLog = createJsonlLogger(path.join(logDir, 'audit.jsonl'));
  const interactionLog = createJsonlLogger(path.join(logDir, 'agent-interactions.jsonl'));
  engine.onAudit = (entry) => auditLog(entry);
  const orchestrator = new Orchestrator({ engine, llm, logInteraction: interactionLog });
  const save = () => { if (persist) fs.writeFileSync(statePath, JSON.stringify(engine.state)); };

  // Serialise mutations so concurrent requests cannot interleave on shared state.
  let queue = Promise.resolve();
  const serial = (fn) => { const run = queue.then(fn, fn); queue = run.catch(() => {}); return run; };

  const hits = new Map();
  const rateLimited = (ip, limit = Number(process.env.AGENT_RATE_LIMIT_PER_MIN) || 30) => {
    const now = Date.now(); const arr = (hits.get(ip) || []).filter(t => now - t < 60000);
    arr.push(now); hits.set(ip, arr); return arr.length > limit;
  };

  const health = () => ({
    ok: true, status: 'ok', product: 'Group Trip Orchestrator',
    mode: llm ? 'live' : 'simulation', liveLlm: !!llm, configured: !!llm,
    provider: llm ? (llmInfo.provider || 'gemini') : null,
    model: llm ? (llmInfo.model || null) : null,
    policyVersion: POLICY.version, signer: signer.kind,
    banner: llm ? null : 'Simulation Mode — Live LLM inference unavailable.'
  });

  const publicState = () => ({ ...engine.snapshot(), agents: AGENT_SPECS, policy: POLICY, health: health() });

  async function runCommand(req, res, type, payload, meta = {}) {
    const actorId = String(req.headers['x-actor-id'] || '');
    if (!actorId) return send(res, 401, { ok: false, error: 'X-Actor-Id header required (simulated persona identity)' });
    const result = await serial(async () => {
      if (meta.expectedPlanVersion != null && Number(meta.expectedPlanVersion) !== engine.state.planVersion) {
        engine.audit('STALE_STATE_REJECTED', { command: type, expected: meta.expectedPlanVersion, current: engine.state.planVersion }, actorId, 'denied');
        return { ok: false, stale: true, error: `Stale state: client plan v${meta.expectedPlanVersion}, server v${engine.state.planVersion}` };
      }
      const r = await orchestrator.dispatch(actorId, type, payload || {});
      save();
      return r;
    });
    const status = result?.stale ? 409 : result?.denied ? 403 : 200;
    return send(res, status, { ok: !!result?.ok, result: sanitize(result), state: publicState() });
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://local');
    const p = url.pathname;
    try {
      if (p === '/api/health' && req.method === 'GET') return send(res, 200, health());
      if (p === '/api/state' && req.method === 'GET') return send(res, 200, publicState());
      if (p === '/api/trace' && req.method === 'GET') return send(res, 200, { trace: filterTrace(engine.state.trace, url.searchParams.get('filter')) });
      if (p === '/api/audit' && req.method === 'GET') return send(res, 200, { audit: engine.state.audit });
      if (p === '/api/monitoring' && req.method === 'GET') return send(res, 200, { metrics: engine.monitoring() });
      if (p === '/api/command' && req.method === 'POST') {
        const body = await readJson(req);
        if (typeof body.type !== 'string' || !/^[A-Z_]{3,40}$/.test(body.type)) return send(res, 400, { ok: false, error: 'Invalid command type' });
        if (body.type === 'SYNTHESIZE_DATES' && rateLimited(req.socket.remoteAddress)) return send(res, 429, { ok: false, error: 'Rate limit exceeded' });
        return runCommand(req, res, body.type, body.payload, { expectedPlanVersion: body.expectedPlanVersion });
      }
      if (p === '/agent' && req.method === 'POST') {
        const body = await readJson(req);
        const route = AGENT_ROUTES[`${body.agent}:${body.task}`];
        if (!route) return send(res, 400, { ok: false, error: `Unknown agent/task. Supported: ${Object.keys(AGENT_ROUTES).join(', ')}` });
        if (rateLimited(req.socket.remoteAddress)) return send(res, 429, { ok: false, error: 'Rate limit exceeded' });
        return runCommand(req, res, route, body.payload, { expectedPlanVersion: body.expectedPlanVersion });
      }
      if (p === '/api/demo/reset' && req.method === 'POST') return runCommand(req, res, 'RESET_DEMO', {});
      if (p.startsWith('/api/') || p === '/agent') return send(res, 404, { ok: false, error: 'Not found' });
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { ok: false, error: 'Method not allowed' });
      return serveStatic(rootDir, p, res);
    } catch (err) {
      const code = err.statusCode || 500;
      if (code === 500) engine.audit('SERVER_ERROR', { path: p, error: String(err.message || err) }, 'system', 'error');
      return send(res, code, { ok: false, error: code === 500 ? 'Internal error' : err.message });
    }
  }

  return { handle, engine, orchestrator, health };
}

function sanitize(r) { if (!r) return r; const { proposal, ...rest } = r; return proposal ? { ...rest, proposalId: proposal.id } : rest; }

export function filterTrace(trace, filter) {
  const f = {
    llm: e => e.source === 'live-llm' || e.source === 'fallback-simulation', rule: e => e.source === 'deterministic-rule',
    human: e => e.source === 'human', exceptions: e => /FAIL|BLOCKED|OVERRIDE/.test(e.policyResult) || ['VALIDATION_FAILED', 'ESCALATED', 'REJECTED'].includes(e.status),
    executed: e => e.status === 'EXECUTED'
  }[filter];
  return f ? trace.filter(f) : trace;
}

function loadOrCreateSecret(file) {
  if (process.env.APPROVAL_SIGNING_SECRET) return process.env.APPROVAL_SIGNING_SECRET;
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const s = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(file, s, { mode: 0o600 });
  return s;
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; let tooLarge = false; const chunks = [];
    req.on('data', c => {
      if (tooLarge) return;
      size += c.length;
      if (size > MAX_BODY) { tooLarge = true; chunks.length = 0; const e = new Error('Payload too large'); e.statusCode = 413; reject(e); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (tooLarge) return;
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { const e = new Error('Malformed JSON body'); e.statusCode = 400; reject(e); }
    });
    req.on('error', reject);
  });
}

function send(res, status, obj) {
  if (res.headersSent) return;
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function serveStatic(rootDir, reqPath, res) {
  if (reqPath === '/' || reqPath === '') reqPath = '/index.html';
  const safe = path.normalize(decodeURIComponent(reqPath)).replace(/^(\.\.[/\\])+/, '');
  if (BLOCKED.some(re => re.test(safe.replace(/\\/g, '/')))) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('404 Not Found'); }
  const filePath = path.join(rootDir, safe);
  if (!filePath.startsWith(rootDir)) { res.writeHead(403); return res.end(); }
  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end(`404 Not Found: ${reqPath}`); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream', 'Content-Length': stats.size, 'Cache-Control': 'no-cache' });
    fs.createReadStream(filePath).pipe(res);
  });
}
