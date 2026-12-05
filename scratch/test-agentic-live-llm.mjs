// Live LLM tests — calls the real provider configured in .env (requires LLM_API_KEY). Not part of `npm test`.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from '../server/env.js';
import { createProviderFromEnv } from '../server/llm-provider.js';
import { GovernanceEngine } from '../js/agentic/governance-engine.js';
import { Orchestrator } from '../js/agentic/agents.js';

loadEnv(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.env'));
const llm = createProviderFromEnv();
const info = { provider: process.env.LLM_PROVIDER || 'gemini', model: process.env.LLM_MODEL || 'gemini-3.5-flash-lite' };
if (!llm) { console.log('SKIP: LLM_API_KEY not configured — live tests require a server-side key.'); process.exit(0); }
console.log(`Provider: ${info.provider} / ${info.model}`);
let failed = 0;
const check = (n, c, d = '') => { console.log(`  ${c ? '✓' : '✗'} ${n} ${c ? '' : d}`); if (!c) failed++; };
const interactions = [];
const run = async (setup) => {
  const engine = new GovernanceEngine(); const orch = new Orchestrator({ engine, llm, logInteraction: (l) => interactions.push(l) });
  setup?.(engine); return { engine, orch };
};

const a = await run();
await a.orch.dispatch('user-1', 'SYNTHESIZE_DATES');
const pa = Object.values(a.engine.state.proposals).find(p => p.type === 'travel_dates');
console.log('Scenario A (default availability):', pa.source, pa.payload.proposedStartDate, '→', pa.payload.proposedEndDate, pa.payload.recommendedFlightId);
check('A: live proposal passed schema + semantic validation', pa.source === 'live-llm', pa.source);

const b = await run((e) => e.dispatch('user-2', 'SET_AVAILABILITY', { dates: ['2026-10-18', '2026-10-19', '2026-10-20', '2026-10-21'] }));
await b.orch.dispatch('user-1', 'SYNTHESIZE_DATES');
const pb = Object.values(b.engine.state.proposals).find(p => p.type === 'travel_dates');
console.log('Scenario B (Priya restricted to 18–21 Oct):', pb.source, pb.payload.proposedStartDate, '→', pb.payload.proposedEndDate);
check('B: output adapts to changed traveller inputs', pb.source === 'live-llm' && pb.payload.proposedStartDate >= '2026-10-18', `${pb.source} ${pb.payload.proposedStartDate}`);

const c = await run((e) => e.dispatch('user-5', 'RESPOND_INVITATION', { accept: true }));
await c.orch.dispatch('user-5', 'TOGGLE_ACTIVITY', { activityId: 'act-203' });
const r = await c.orch.dispatch('user-5', 'TOGGLE_ACTIVITY', { activityId: 'act-304' });
const pc = c.engine.state.proposals[r.proposalId];
console.log('Scenario C (Aditi budget escalation):', pc?.payload.messageSource, '-', pc?.payload.message);
check('C: deterministic escalation + live personalised message', r.escalated && pc.payload.messageSource === 'live-llm', pc?.payload.messageSource);
check('C: cap not raised by LLM', c.engine.state.travellers.find(t => t.id === 'user-5').spendingCapPaise === 2500000);

for (const l of interactions) console.log(`  [log] ${l.agent} attempt ${l.attempt}: ${l.validation}${l.errors?.length ? ' — ' + l.errors.join('; ') : ''}${l.error ? ' — ' + l.error : ''}`);
console.log(`\nLLM calls: ${interactions.length}; failed checks: ${failed}`);
process.exit(failed ? 1 : 0);
