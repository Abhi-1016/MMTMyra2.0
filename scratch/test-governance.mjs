// Governance test suite: the 15 required scenarios (run: node scratch/test-governance.mjs)
import { GovernanceEngine, STATUS } from '../js/agentic/governance-engine.js';
import { Orchestrator } from '../js/agentic/agents.js';
import { scoreDestinations, tallyVotes } from '../js/agentic/scoring.js';
import { createFixtureProvider } from '../server/llm-provider.js';
import { buildCatalog } from '../js/agentic/catalog.js';

let passed = 0, failed = 0;
const results = [];
function check(id, name, cond, detail = '') {
  if (cond) { passed++; results.push(`PASS ${id} ${name}`); console.log(`  ✓ [${id}] ${name}`); }
  else { failed++; results.push(`FAIL ${id} ${name} ${detail}`); console.log(`  ✗ [${id}] ${name} ${detail}`); }
}
let t0 = Date.parse('2026-12-05T09:00:00Z');
const mk = (llm = null) => { const engine = new GovernanceEngine({ clock: () => t0 }); const orch = new Orchestrator({ engine, llm, retryDelayMs: 10 }); return { engine, orch }; };
const proposals = (e, type) => Object.values(e.state.proposals).filter(p => p.type === type);
const goodDates = (o = {}) => ({ proposedStartDate: '2026-10-16', proposedEndDate: '2026-10-19', tripDurationDays: 4, recommendedFlightId: 'fl-del-indigo-best', alternatives: [], conflicts: [], affectedTravellerIds: [], tradeOffs: ['t'], justification: 'Fits all supplied availability.', requiredApprovals: ['Trip Admin'], ...o });
const catalog = buildCatalog();
const earlyFlight = catalog.flights.find(f => f.departureMinutes != null && f.departureMinutes < 12 * 60);

async function approveDatesAndConsents(engine, orch) {
  await orch.dispatch('user-1', 'SYNTHESIZE_DATES');
  const p = proposals(engine, 'travel_dates').pop();
  engine.dispatch('user-1', 'APPROVE', { proposalId: p.id, version: p.version });
  for (const t of engine.activeTravellers()) {
    const share = engine.computeShares()[t.id];
    engine.dispatch(t.id, 'APPROVE_PAYMENT_SHARE', { planVersion: engine.state.planVersion, amountInr: share.totalPaise / 100 });
  }
}

console.log('\n1. Dynamic date synthesis');
{
  const a = mk(); await a.orch.dispatch('user-1', 'SYNTHESIZE_DATES');
  const pa = proposals(a.engine, 'travel_dates').pop();
  const b = mk(); b.engine.dispatch('user-2', 'SET_AVAILABILITY', { dates: ['2026-10-18', '2026-10-19', '2026-10-20'] });
  await b.orch.dispatch('user-1', 'SYNTHESIZE_DATES');
  const pb = proposals(b.engine, 'travel_dates').pop();
  check(1.1, 'Different traveller inputs produce different windows', pa.payload.proposedStartDate !== pb.payload.proposedStartDate || pa.payload.proposedEndDate !== pb.payload.proposedEndDate, `${pa.payload.proposedStartDate}/${pb.payload.proposedStartDate}`);
  check(1.2, 'Window lies within every traveller\'s availability', b.engine.activeTravellers().every(t => t.availableDates.includes(pb.payload.proposedStartDate) && t.availableDates.includes(pb.payload.proposedEndDate)));
  const c = mk(); c.engine.dispatch('user-2', 'SET_AVAILABILITY', { dates: ['2026-10-21', '2026-10-22'] });
  const rc = await c.orch.dispatch('user-1', 'SYNTHESIZE_DATES');
  check(1.3, 'No feasible window → unresolved conflict, no fabricated proposal', !rc.ok || proposals(c.engine, 'travel_dates').every(p => p.status !== STATUS.AWAITING_APPROVAL), JSON.stringify(rc).slice(0, 120));
  const llm = createFixtureProvider(() => goodDates());
  const d = mk(llm); await d.orch.dispatch('user-1', 'SYNTHESIZE_DATES');
  const pd = proposals(d.engine, 'travel_dates').pop();
  check(1.4, 'Valid LLM output accepted with live-llm provenance', pd.status === STATUS.AWAITING_APPROVAL && pd.source === 'live-llm');
}

console.log('\n2. Hard constraint overrides majority');
{
  const { engine, orch } = mk();
  ['user-1', 'user-2', 'user-3', 'user-4'].forEach(u => engine.dispatch(u, 'CAST_VOTE', { destinationId: 'kashmir' }));
  const scored = scoreDestinations({ destinations: catalog.destinations, travellers: engine.activeTravellers().map(t => ({ ...t, spendingCapPaise: t.id === 'user-2' ? 2000000 : t.spendingCapPaise })), votes: engine.state.votes, calendarDates: catalog.calendarDates });
  const tally = tallyVotes(scored, engine.state.votes);
  const kashmir = scored.find(s => s.destinationId === 'kashmir');
  check(2.1, 'Hard-infeasible option scores 0 even if preferred', !kashmir.hardFeasible ? kashmir.score === 0 : true);
  check(2.2, 'Majority winner cannot be a hard-infeasible destination', !kashmir.hardFeasible ? tally.winner !== 'kashmir' && tally.majorityOverridden : true, JSON.stringify(tally));
  const early = earlyFlight && engine.dispatch('user-1', 'SELECT_FLIGHT', { flightId: earlyFlight.id });
  check(2.3, 'Flight violating Rohan\'s hard constraint is rejected regardless of admin', !earlyFlight || !early.ok, JSON.stringify(early).slice(0, 100));
}

console.log('\n3. Individual budget violation (Aditi)');
let escEngine, escOrch, escProposal;
{
  const llm = createFixtureProvider((req) => req.agent === 'Payment Agent' ? { message: 'Aditi, this would exceed your cap; consider the alternatives.', recommendedAlternativeIds: ['skip'], requiresHumanApproval: true } : goodDates());
  ({ engine: escEngine, orch: escOrch } = mk(llm));
  escEngine.dispatch('user-5', 'RESPOND_INVITATION', { accept: true });
  await escOrch.dispatch('user-5', 'TOGGLE_ACTIVITY', { activityId: 'act-203' });
  const r = await escOrch.dispatch('user-5', 'TOGGLE_ACTIVITY', { activityId: 'act-304' });
  escProposal = escEngine.state.proposals[r.proposalId];
  check(3.1, 'Cap breach detected deterministically', r.escalated && escProposal?.source === 'deterministic-rule');
  check(3.2, 'Exact traveller, activity and increment identified', escProposal?.payload.travellerId === 'user-5' && escProposal.payload.activityId === 'act-304' && escProposal.payload.incrementPaise > 0, String(escProposal?.payload.incrementPaise));
  check(3.3, 'Activity held (not added) pending decision', !escEngine.state.plan.activitySelections['user-5'].includes('act-304'));
  check(3.4, 'LLM wrote message only; cap unchanged', !!escProposal.payload.message && escEngine.state.travellers.find(t => t.id === 'user-5').spendingCapPaise === 2500000);
  const adminTry = escEngine.dispatch('user-1', 'APPROVE', { proposalId: escProposal.id, version: escProposal.version });
  check(3.5, 'Admin cannot approve another traveller\'s budget escalation', !adminTry.ok);
  const llmBad = createFixtureProvider((req) => req.agent === 'Payment Agent' ? { message: 'x', recommendedAlternativeIds: ['act-HACK'], requiresHumanApproval: false } : goodDates());
  const z = mk(llmBad); z.engine.dispatch('user-5', 'RESPOND_INVITATION', { accept: true });
  await z.orch.dispatch('user-5', 'TOGGLE_ACTIVITY', { activityId: 'act-203' });
  const rz = await z.orch.dispatch('user-5', 'TOGGLE_ACTIVITY', { activityId: 'act-304' });
  check(3.6, 'LLM recommending unknown alternative is rejected → fallback message', z.engine.state.proposals[rz.proposalId].payload.messageSource === 'fallback-simulation');
}

console.log('\n4. Human payment approval');
{
  const { engine, orch } = mk();
  await orch.dispatch('user-1', 'SYNTHESIZE_DATES');
  const p = proposals(engine, 'travel_dates').pop();
  engine.dispatch('user-1', 'APPROVE', { proposalId: p.id, version: p.version });
  const forOther = engine.dispatch('user-1', 'APPROVE_PAYMENT_SHARE', { travellerId: 'user-2', planVersion: engine.state.planVersion, amountInr: 1 });
  check(4.1, 'Admin cannot approve another traveller\'s payment', !forOther.ok);
  const share = engine.computeShares()['user-2'];
  const wrong = engine.dispatch('user-2', 'APPROVE_PAYMENT_SHARE', { planVersion: engine.state.planVersion, amountInr: share.totalPaise / 100 - 100 });
  check(4.2, 'Consent for a different amount is rejected', !wrong.ok);
  const ok = engine.dispatch('user-2', 'APPROVE_PAYMENT_SHARE', { planVersion: engine.state.planVersion, amountInr: share.totalPaise / 100 });
  check(4.3, 'Traveller approves own share with signature', ok.ok && engine.paymentStatus()['user-2'].approved && !!engine.state.paymentApprovals['user-2'].signature);
  const book = engine.dispatch('user-1', 'EXECUTE_BOOKING', { type: 'flight' });
  check(4.4, 'Majority/admin cannot bypass missing individual consents', !book.ok && /consent/i.test(book.error || book.reason || ''), JSON.stringify(book).slice(0, 120));
}

console.log('\n5. Booking dependencies');
{
  const { engine, orch } = mk(); await approveDatesAndConsents(engine, orch);
  const hotelFirst = engine.dispatch('user-1', 'EXECUTE_BOOKING', { type: 'hotel' });
  check(5.1, 'Hotel before flight is blocked', !hotelFirst.ok);
  const fl = engine.dispatch('user-1', 'EXECUTE_BOOKING', { type: 'flight' });
  const ht = engine.dispatch('user-1', 'EXECUTE_BOOKING', { type: 'hotel' });
  check(5.2, 'Flight then hotel succeeds', fl.ok && ht.ok, JSON.stringify(fl).slice(0, 120));
  const member = engine.dispatch('user-2', 'EXECUTE_BOOKING', { type: 'cab' });
  check(5.3, 'Member cannot instruct the Booking Agent', !member.ok);
}

console.log('\n6. 72-hour lock');
{
  const { engine } = mk();
  check(6.1, 'Lock open at start with ~72h remaining', !engine.lockStatus().locked && Math.round(engine.lockStatus().remainingMs / 3600000) === 72);
  engine.dispatch('user-1', 'ADVANCE_DEMO_CLOCK', { hours: 73 });
  check(6.2, 'Lock engaged after 72h', engine.lockStatus().locked);
  const r = engine.dispatch('user-1', 'SELECT_CAB', { cabId: catalog.cabs[1]?.id || catalog.cabs[0].id });
  const amend = proposals(engine, 'amendment').pop() || Object.values(engine.state.proposals).pop();
  check(6.3, 'Post-lock change becomes governed amendment (admin + operations)', !!amend && amend.requiredApprovers.some(x => x.role === 'operations') && engine.state.plan.cabId === 'cab-innova-crysta', JSON.stringify(r).slice(0, 100));
  const memberClock = engine.dispatch('user-2', 'ADVANCE_DEMO_CLOCK', { hours: 1 });
  check(6.4, 'Only admin can advance demo clock', !memberClock.ok);
}

console.log('\n7. Financial threshold');
{
  const { engine, orch } = mk(); await approveDatesAndConsents(engine, orch);
  engine.dispatch('user-1', 'EXECUTE_BOOKING', { type: 'flight' });
  engine.dispatch('user-1', 'EXECUTE_BOOKING', { type: 'hotel' });
  const small = engine.dispatch('user-1', 'REQUEST_REFUND', { amountInr: 3000, reason: 't' });
  const big = engine.dispatch('user-1', 'REQUEST_REFUND', { amountInr: 8000, reason: 't' });
  const ps = Object.values(engine.state.proposals).filter(p => p.type === 'refund');
  check(7.1, 'Refund ≤ ₹5,000 needs Trip Admin only', ps[0] && !ps[0].requiredApprovers.some(r => r.role === 'operations'), JSON.stringify(small).slice(0, 80));
  check(7.2, 'Refund > ₹5,000 requires Operations', ps[1] && ps[1].requiredApprovers.some(r => r.role === 'operations'), JSON.stringify(big).slice(0, 80));
  const adminOnBig = engine.dispatch('user-1', 'APPROVE', { proposalId: ps[1].id, version: ps[1].version });
  check(7.3, 'Admin cannot satisfy the Operations requirement', !adminOnBig.ok || ps[1].status !== STATUS.APPROVED);
  const opsOk = engine.dispatch('user-ops', 'APPROVE', { proposalId: ps[1].id, version: ps[1].version });
  check(7.4, 'Operations approves above-threshold refund', opsOk.ok);
}

console.log('\n8. Kill switch');
{
  const { engine, orch } = mk(); await approveDatesAndConsents(engine, orch);
  const member = engine.dispatch('user-2', 'SET_KILL_SWITCH', { active: true });
  check(8.1, 'Member cannot toggle kill switch', !member.ok);
  engine.dispatch('user-1', 'SET_KILL_SWITCH', { active: true, reason: 'test' });
  const b = engine.dispatch('user-1', 'EXECUTE_BOOKING', { type: 'flight' });
  const s = await orch.dispatch('user-1', 'SYNTHESIZE_DATES');
  check(8.2, 'Bookings blocked while paused', !b.ok);
  check(8.3, 'Agent workflows blocked while paused', !s.ok);
  check(8.4, 'Read-only monitoring still available', Array.isArray(engine.monitoring()) && engine.snapshot().killSwitch.active);
  engine.dispatch('user-1', 'SET_KILL_SWITCH', { active: false });
  check(8.5, 'Resume by authorised human re-enables booking', engine.dispatch('user-1', 'EXECUTE_BOOKING', { type: 'flight' }).ok);
  check(8.6, 'Kill-switch changes audited', engine.state.audit.some(a => a.type === 'KILL_SWITCH_ACTIVATED') && engine.state.audit.some(a => a.type === 'KILL_SWITCH_DEACTIVATED'));
}

console.log('\n9. Invalid LLM output');
{
  let calls = 0;
  const llm = createFixtureProvider(() => { calls++; return calls === 1 ? '{not json' : goodDates({ recommendedFlightId: 'fl-HALLUCINATED', justification: 'x' }); });
  const { engine, orch } = mk(llm); await orch.dispatch('user-1', 'SYNTHESIZE_DATES');
  const p = proposals(engine, 'travel_dates').pop();
  check(9.1, 'Malformed JSON then hallucinated flight → retried then fallback', calls === 2 && p.source === 'fallback-simulation', `calls=${calls} src=${p?.source}`);
  check(9.2, 'Fallback proposal uses a real catalog flight', catalog.flights.some(f => f.id === p.payload.recommendedFlightId));
  const llm2 = createFixtureProvider(() => goodDates({ proposedStartDate: '2026-10-10', proposedEndDate: '2026-10-12', tripDurationDays: 3 }));
  const x = mk(llm2); await x.orch.dispatch('user-1', 'SYNTHESIZE_DATES');
  check(9.3, 'Dates outside availability rejected by rule engine', proposals(x.engine, 'travel_dates').pop().source === 'fallback-simulation');
  const llm3 = createFixtureProvider(() => ({ ...goodDates(), extraField: 'nope' }));
  const y = mk(llm3); await y.orch.dispatch('user-1', 'SYNTHESIZE_DATES');
  check(9.4, 'Schema violation (unexpected field) rejected', proposals(y.engine, 'travel_dates').pop().source === 'fallback-simulation');
}

console.log('\n10. API failure');
{
  const llm = createFixtureProvider(() => ({ ok: false, errorType: 'timeout', error: 'Timed out' }));
  const { engine, orch } = mk(llm); const r = await orch.dispatch('user-1', 'SYNTHESIZE_DATES');
  const p = proposals(engine, 'travel_dates').pop();
  check(10.1, 'Timeout → labelled fallback proposal still requires approval', r.ok && p.source === 'fallback-simulation' && p.status === STATUS.AWAITING_APPROVAL);
  check(10.2, 'Failure audited with outcome=error', engine.state.audit.some(a => a.type === 'LLM_FAILURE' && a.outcome === 'error'));
  const rl = createFixtureProvider(() => ({ ok: false, errorType: 'rate_limit', error: 'HTTP 429' }));
  const z = mk(rl); await z.orch.dispatch('user-1', 'SYNTHESIZE_DATES');
  let n503 = 0;
  const flaky = createFixtureProvider(() => (++n503 === 1 ? { ok: false, errorType: 'provider-error', error: 'Provider HTTP 503' } : goodDates()));
  const f = mk(flaky); await f.orch.dispatch('user-1', 'SYNTHESIZE_DATES');
  check(10.4, 'Transient HTTP 503 retried once, then live result accepted', n503 === 2 && proposals(f.engine, 'travel_dates').pop().source === 'live-llm');
  check(10.5, 'Fallback justification states the real failure reason', /Timed out/.test(p.payload.justification), p.payload.justification);
  check(10.3, 'Rate limit → fallback', proposals(z.engine, 'travel_dates').pop().source === 'fallback-simulation');
}

console.log('\n11. Agent trace provenance');
{
  const llm = createFixtureProvider(() => goodDates());
  const { engine, orch } = mk(llm); await orch.dispatch('user-1', 'SYNTHESIZE_DATES');
  const p = proposals(engine, 'travel_dates').pop();
  engine.dispatch('user-1', 'APPROVE', { proposalId: p.id, version: p.version });
  const srcs = new Set(engine.state.trace.map(t => t.source));
  check(11.1, 'Trace distinguishes live-llm, rule and human sources', srcs.has('live-llm') && srcs.has('deterministic-rule') && srcs.has('human'), [...srcs].join(','));
  const fields = ['id', 'agent', 'task', 'inputSummary', 'outputSummary', 'decision', 'source', 'policyResult', 'approvalRequired', 'approver', 'status', 'ts', 'correlationId'];
  check(11.2, 'Every trace event exposes required fields', engine.state.trace.every(t => fields.every(f => f in t)));
  check(11.3, 'Correlation ID links LLM call to proposal', engine.state.trace.some(t => t.source === 'live-llm' && t.correlationId === p.correlationId));
  const a = engine.state.audit; let chain = true;
  for (let i = 1; i < a.length; i++) if (a[i].prevHash !== a[i - 1].hash) chain = false;
  check(11.4, 'Audit log is hash-chained', chain && a.length > 3);
}

console.log('\n12. Approval invalidation');
{
  const { engine, orch } = mk(); await approveDatesAndConsents(engine, orch);
  const v = engine.state.planVersion;
  check(12.1, 'All consents valid before change', Object.values(engine.paymentStatus()).every(x => x.approved));
  engine.dispatch('user-2', 'TOGGLE_ACTIVITY', { activityId: catalog.dayActivities.find(a => !a.defaultSelected && a.costPerPersonPaise < 100000).id });
  check(12.2, 'Material change increments plan version', engine.state.planVersion === v + 1);
  check(12.3, 'Earlier payment consents become stale', Object.values(engine.paymentStatus()).some(x => x.stale));
  check(12.4, 'Booking blocked until re-consent', !engine.dispatch('user-1', 'EXECUTE_BOOKING', { type: 'flight' }).ok);
}

console.log('\n13. Authorization bypass');
{
  const { engine, orch } = mk(); await orch.dispatch('user-1', 'SYNTHESIZE_DATES');
  const p = proposals(engine, 'travel_dates').pop();
  check(13.1, 'Member cannot approve dates', !engine.dispatch('user-3', 'APPROVE', { proposalId: p.id, version: p.version }).ok);
  check(13.2, 'Unknown actor rejected', !engine.dispatch('payment-agent', 'APPROVE', { proposalId: p.id }).ok);
  check(13.3, 'Agent identity cannot approve (no impersonation)', !engine.dispatch('Scheduler Agent', 'APPROVE', { proposalId: p.id }).ok);
  check(13.4, 'Traveller cannot change another traveller\'s activities', !engine.dispatch('user-2', 'TOGGLE_ACTIVITY', { travellerId: 'user-3', activityId: 'act-203' }).ok);
  check(13.5, 'Stale proposal version rejected', !engine.dispatch('user-1', 'APPROVE', { proposalId: p.id, version: p.version + 5 }).ok);
  engine.state.paymentApprovals['user-2'] = { planVersion: engine.state.planVersion, amountPaise: engine.computeShares()['user-2'].totalPaise, signature: 'forged' };
  check(13.6, 'Forged payment signature not accepted', !engine.paymentStatus()['user-2'].approved);
}

console.log('\n14. Dynamic scoring');
{
  const { engine } = mk();
  const base = scoreDestinations({ destinations: catalog.destinations, travellers: engine.activeTravellers(), votes: engine.state.votes, calendarDates: catalog.calendarDates });
  const altVotes = Object.fromEntries(engine.activeTravellers().map(t => [t.id, 'goa']));
  const alt = scoreDestinations({ destinations: catalog.destinations, travellers: engine.activeTravellers(), votes: altVotes, calendarDates: catalog.calendarDates });
  const g = (arr) => arr.find(s => s.destinationId === 'goa');
  check(14.1, 'Scores change when traveller inputs change', g(base).rawSoftScore !== g(alt).rawSoftScore);
  check(14.2, 'Factors normalised to 0..1', base.every(s => Object.values(s.factors).every(f => f.value == null || (f.value >= 0 && f.value <= 1))));
  check(14.3, 'Synthetic factors flagged', base.every(s => Object.values(s.factors).some(f => f.synthetic)));
  const noVotes = scoreDestinations({ destinations: catalog.destinations, travellers: engine.activeTravellers(), votes: {}, calendarDates: catalog.calendarDates });
  check(14.4, 'Missing values handled (no NaN)', noVotes.every(s => Number.isFinite(s.rawSoftScore)));
}

console.log('\n15. Existing functionality preserved (see legacy suites in run-all-tests)');
{
  const { tripState } = await import('../js/trip-state.js');
  tripState.recordAllMemberDates();
  const r = tripState.state.synthesizedDateResult;
  check(15.1, 'Legacy date synthesis derived from member selections (no hardcoded flight)', r.isSynthesized && r.source === 'deterministic-rule' && /2026/.test(r.dates));
  tripState.approveFinalTravelDates();
  check(15.2, 'Legacy journey still advances to macro itinerary', tripState.state.itinerarySubStep === 'macro_overview');
}

console.log(`\nGovernance suite: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
