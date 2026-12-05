// HTTP integration tests for the governed backend (run: node scratch/test-backend-http.mjs)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.js';
import { createFixtureProvider } from '../server/llm-provider.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gto-http-'));
let passed = 0, failed = 0;
const check = (name, cond, detail = '') => { if (cond) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name} ${detail}`); } };

const llm = createFixtureProvider(() => ({ proposedStartDate: '2026-10-16', proposedEndDate: '2026-10-19', tripDurationDays: 4, recommendedFlightId: 'fl-del-indigo-best', alternatives: [], conflicts: [], affectedTravellerIds: [], tradeOffs: ['none'], justification: 'Fits every traveller.', requiredApprovals: ['Trip Admin'], apiKey: undefined }));
const app = createApp({ rootDir: root, llm, llmInfo: { provider: 'fixture', model: 'mock' }, dataDir: path.join(tmp, 'data'), logDir: path.join(tmp, 'logs'), signingSecret: 'test-secret', persist: true });
const server = http.createServer((req, res) => app.handle(req, res));
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const call = async (method, p, { body, actor, raw } = {}) => {
  const headers = { 'content-type': 'application/json' }; if (actor) headers['x-actor-id'] = actor;
  const res = await fetch(base + p, { method, headers, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  let json = null; const text = await res.text(); try { json = JSON.parse(text); } catch { /* static */ }
  return { status: res.status, json, text };
};

try {
  const h = await call('GET', '/api/health');
  check('GET /api/health reports live mode without secrets', h.status === 200 && h.json.liveLlm === true && !/key/i.test(JSON.stringify(h.json).replace(/signer/, '')));
  const s = await call('GET', '/api/state');
  check('GET /api/state returns travellers, agents, policy', s.status === 200 && s.json.travellers.length === 5 && s.json.agents.length === 7 && s.json.policy.planLockHours === 72);
  const noActor = await call('POST', '/agent', { body: { agent: 'scheduler', task: 'synthesize_dates' } });
  check('POST /agent without X-Actor-Id → 401', noActor.status === 401);
  const unknown = await call('POST', '/agent', { actor: 'user-1', body: { agent: 'scheduler', task: 'hack' } });
  check('POST /agent unknown agent/task → 400', unknown.status === 400);
  const ag = await call('POST', '/agent', { actor: 'user-1', body: { agent: 'scheduler', task: 'synthesize_dates', expectedPlanVersion: s.json.planVersion } });
  const prop = Object.values(ag.json.state.proposals).find(p => p.type === 'travel_dates');
  check('POST /agent scheduler → validated live-llm proposal awaiting approval', ag.status === 200 && prop?.source === 'live-llm' && prop.status === 'AWAITING_APPROVAL');
  const memberApprove = await call('POST', '/api/command', { actor: 'user-3', body: { type: 'APPROVE', payload: { proposalId: prop.id, version: prop.version } } });
  check('Member approving dates via API → 403', memberApprove.status === 403 && memberApprove.json.ok === false);
  const forged = await call('POST', '/api/command', { actor: 'user-1', body: { type: 'APPROVE_PAYMENT_SHARE', payload: { travellerId: 'user-2', planVersion: 1, amountInr: 1 } } });
  check('Admin approving another traveller\'s payment via API rejected', forged.json.ok === false);
  const stale = await call('POST', '/api/command', { actor: 'user-1', body: { type: 'SET_KILL_SWITCH', payload: { active: true }, expectedPlanVersion: 999 } });
  check('Stale plan version → 409', stale.status === 409 && stale.json.result.stale);
  const badType = await call('POST', '/api/command', { actor: 'user-1', body: { type: 'rm -rf' } });
  check('Invalid command type → 400', badType.status === 400);
  const malformed = await call('POST', '/api/command', { actor: 'user-1', raw: '{"type":' });
  check('Malformed JSON body → 400', malformed.status === 400);
  const big = await call('POST', '/api/command', { actor: 'user-1', raw: JSON.stringify({ type: 'CAST_VOTE', payload: { pad: 'x'.repeat(70 * 1024) } }) });
  check('Body > 64 KiB → 413', big.status === 413);
  const tr = await call('GET', '/api/trace?filter=llm');
  check('GET /api/trace?filter=llm returns only LLM events', tr.json.trace.length > 0 && tr.json.trace.every(t => t.source === 'live-llm' || t.source === 'fallback-simulation'));
  const au = await call('GET', '/api/audit');
  check('GET /api/audit returns append-only chained events', au.json.audit.length > 3 && au.json.audit.every((a, i) => i === 0 || a.prevHash === au.json.audit[i - 1].hash));
  const mon = await call('GET', '/api/monitoring');
  check('GET /api/monitoring returns 4 metrics with status', mon.json.metrics.length === 4 && mon.json.metrics.every(m => ['Normal', 'Warning', 'Critical', 'Insufficient data'].includes(m.status)));
  for (const f of ['/.env', '/data/runtime/state.json', '/logs/audit.jsonl', '/.git/config', '/server/app.js', '/../../etc/passwd']) {
    const r = await call('GET', f); check(`Static server blocks ${f}`, r.status === 403 || r.status === 404, String(r.status));
  }
  const idx = await call('GET', '/index.html');
  check('Static index.html served', idx.status === 200 && idx.text.includes('Group Trip Orchestrator'));
  const persisted = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'state.json'), 'utf8'));
  check('State persisted to disk', Object.keys(persisted.proposals).length > 0);
  const logs = fs.readFileSync(path.join(tmp, 'logs', 'agent-interactions.jsonl'), 'utf8');
  check('Agent interactions logged with prompt version, no secrets', /promptVersion/.test(logs) && !/AIza|test-secret/.test(logs));
  process.env.AGENT_RATE_LIMIT_PER_MIN = '3';
  let last; for (let i = 0; i < 5; i++) last = await call('POST', '/agent', { actor: 'user-1', body: { agent: 'consensus', task: 'score' } });
  check('Rate limit → 429', last.status === 429);
} finally {
  server.close(); fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\nBackend HTTP suite: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
