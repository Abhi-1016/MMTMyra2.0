// js/agentic/agents.js - Seven distinct agent handlers and the Orchestrator that routes work between them.
// LLM-enabled: Scheduler Agent (date synthesis), Payment Agent (escalation communication), Support Agent (recovery explanation).
// Deterministic: Orchestrator routing, Preference Agent, Consensus Agent, Booking Agent, all validation and policy checks.
// When no live LLM is configured (static hosting) every LLM step uses a deterministic fallback that is LABELLED as such.

import { POLICY } from './policy.js';
import { STATUS, SOURCE } from './governance-engine.js';
import * as R from './rule-engine.js';
import { validateSchema, parseJsonStrict, SCHEMAS } from './schema.js';
import { scoreDestinations, tallyVotes } from './scoring.js';
import { formatInr } from './money.js';

export const AGENT_SPECS = [
  { name: 'Orchestrator', kind: 'deterministic', responsibilities: 'Routes commands to agents, sequences workflow stages, enforces kill switch and plan lock before any agent acts.',
    inputs: 'Human commands, agent follow-ups, shared trip state', outputs: 'Agent invocations, trace events', tools: 'Governance engine dispatch, audit log',
    decisionRights: 'Sequencing only; cannot approve or execute financial actions', escalation: 'Any agent failure, kill switch active, plan locked', sharedState: 'Reads all; writes trace/audit' },
  { name: 'Preference Agent', kind: 'deterministic', responsibilities: 'Normalises each traveller\'s availability, budget, diet and constraints; detects hard vs soft conflicts; asks each traveller to confirm the interpretation.',
    inputs: 'Traveller profiles, availability, caps, constraint notes', outputs: 'Per-traveller interpretation proposals; conflict list', tools: 'Rule engine (feasible windows, departure constraints)',
    decisionRights: 'Proposes interpretations; only the traveller confirms', escalation: 'No common availability; hard constraint conflicts', sharedState: 'Writes preference_interpretation proposals' },
  { name: 'Consensus Agent', kind: 'deterministic', responsibilities: 'Scores destinations dynamically, filters hard-infeasible options, tallies votes and enforces hard constraints over majority.',
    inputs: 'Destination inventory, traveller interests/caps, votes', outputs: 'Ranked shortlist with explanations; vote outcome', tools: 'scoring.js, tallyVotes',
    decisionRights: 'Ranks and filters; the group votes; majority cannot select a hard-infeasible option', escalation: 'Majority choice infeasible; tie', sharedState: 'Writes scoring, shortlist, destination_shortlist proposal' },
  { name: 'Scheduler Agent', kind: 'live-llm', responsibilities: 'Synthesises travel dates from availability, constraints, duration, budget and flight inventory using live LLM reasoning; output is rule-validated.',
    inputs: 'Availability, hard constraints, flight inventory (ids/times/fares), duration policy', outputs: 'Structured date proposal (JSON) with alternatives, conflicts, trade-offs, justification', tools: 'LLM provider, validateDateProposal, feasibleWindows',
    decisionRights: 'Proposes only; Trip Admin approves', escalation: 'Validation failure after retry; no feasible window; provider failure', sharedState: 'Writes travel_dates proposals' },
  { name: 'Payment Agent', kind: 'hybrid', responsibilities: 'Computes per-traveller shares in integer paise, detects cap breaches deterministically, retrieves alternatives and uses the LLM only to write the personalised escalation message.',
    inputs: 'Plan selections, caps, catalogue prices', outputs: 'Shares, cap breaches, budget_escalation proposals, escalation message', tools: 'computeShares, capBreaches, LLM provider, validateEscalationOutput',
    decisionRights: 'None over money: cannot raise caps or approve payments; each traveller approves own share', escalation: 'Any cap breach; increments above the financial threshold go to Operations', sharedState: 'Reads plan; writes escalation proposals' },
  { name: 'Booking Agent', kind: 'deterministic', responsibilities: 'Executes simulated bookings strictly in dependency order once all authorisations match the current plan version.',
    inputs: 'Approved dates, valid payment consents, booking dependency graph', outputs: 'Simulated booking references and wallet debits', tools: 'EXECUTE_BOOKING (simulated inventory & Group Wallet)',
    decisionRights: 'Executes only after human authorisation; never initiates', escalation: 'Missing/stale consent, dependency violation, kill switch', sharedState: 'Writes bookings, wallet' },
  { name: 'Support Agent', kind: 'live-llm', responsibilities: 'Monitors simulated disruptions, ranks supplied recovery options with an LLM explanation, routes material changes to humans; handles refunds.',
    inputs: 'Disruption event, recovery option catalogue, plan', outputs: 'Recovery proposal; refund proposals', tools: 'LLM provider, validateRecoveryOutput',
    decisionRights: 'Recommends only; Trip Admin approves material changes; Operations above threshold', escalation: 'Every disruption; refunds above threshold', sharedState: 'Writes recovery/refund proposals' }
];

export const PROMPTS = {
  scheduler: {
    version: 'scheduler-v1',
    system: 'You are the Scheduler Agent of a governed group-travel orchestration system. You PROPOSE travel dates; deterministic rules verify them and a human Trip Admin approves them. Use ONLY the travellers, dates and flight ids supplied in the context. Never invent flights, prices or travellers. Hard constraints (availability, departure time limits) must never be violated; if no window satisfies all hard constraints, say so in conflicts. Respond with a single JSON object matching the provided schema. Do not include chain-of-thought; give a concise justification.'
  },
  payment: {
    version: 'payment-escalation-v1',
    system: 'You are the Payment Agent communicator. A deterministic rule engine has already detected an individual spending-cap violation and computed all figures. Write a short, respectful, personalised message (max 90 words) to the affected traveller explaining the exact excess, and recommend 0-3 of the supplied alternative ids. Only cite rupee figures supplied in the context. You cannot approve payments, raise limits or claim anything has been approved or charged; the traveller must decide. Respond with JSON matching the schema; set requiresHumanApproval to true.'
  },
  support: {
    version: 'support-recovery-v1',
    system: 'You are the Support Agent. A simulated travel disruption occurred. Choose the single best recovery option ONLY from the supplied option ids, considering affected travellers, cost per person and itinerary impact. Explain briefly (max 80 words). A human must approve. Respond with JSON matching the schema.'
  }
};

function rid() { return `corr-${Math.random().toString(36).slice(2, 10)}`; }

export class Orchestrator {
  // llm: async ({agent, task, system, user, schema, correlationId}) => {ok, text, provider, model, usage, error, errorType}
  constructor({ engine, llm = null, logInteraction = null, retryDelayMs = 1200 }) {
    this.engine = engine; this.llm = llm; this.logInteraction = logInteraction; this.retryDelayMs = retryDelayMs;
  }

  get liveEnabled() { return !!this.llm; }

  async dispatch(actorId, type, payload = {}) {
    const e = this.engine;
    const orchestrated = { RUN_PREFERENCE_ANALYSIS: 1, RUN_CONSENSUS: 1, CLOSE_VOTE: 1, SYNTHESIZE_DATES: 1 };
    if (orchestrated[type]) {
      if (!e.person(actorId)) return e.deny(actorId, type, 'Unknown actor');
      if (e.state.killSwitch.active) return e.deny(actorId, type, 'Autonomous agent workflows are paused (kill switch active); monitoring remains available');
      e.trace({ agent: 'Orchestrator', task: `Route ${type}`, source: SOURCE.RULE, inputSummary: `Requested by ${e.person(actorId).name}`, decision: 'Routed to specialist agent', status: STATUS.EXECUTED });
      if (type === 'RUN_PREFERENCE_ANALYSIS') return this.preferenceAgent(actorId);
      if (type === 'RUN_CONSENSUS') return this.consensusAgent(actorId);
      if (type === 'CLOSE_VOTE') return this.closeVote(actorId);
      if (type === 'SYNTHESIZE_DATES') return this.schedulerAgent(actorId);
    }
    const res = e.dispatch(actorId, type, payload);
    if (res?.followUp) await this.handleFollowUp(res.followUp);
    return res;
  }

  async handleFollowUp(f) {
    if (f.task === 'budget_escalation_message') return this.paymentEscalation(f.proposalId);
    if (f.task === 'disruption_recovery') return this.supportRecovery();
  }

  // ---------- Preference Agent (deterministic) ----------
  preferenceAgent(actorId) {
    const e = this.engine;
    const travellers = e.activeTravellers();
    const windows = R.feasibleWindows(travellers, e.catalog.calendarDates, POLICY.minTripDays, POLICY.maxTripDays);
    const conflicts = [];
    travellers.forEach(t => {
      const others = travellers.filter(o => o.id !== t.id);
      const alone = t.availableDates.filter(d => !others.every(o => o.availableDates.includes(d)));
      if (alone.length) conflicts.push({ travellerId: t.id, kind: 'soft', detail: `${t.name} offered ${alone.join(', ')} which not everyone can make` });
      if (t.hardConstraints?.earliestDay1DepartureMinutes != null) conflicts.push({ travellerId: t.id, kind: 'hard', detail: `${t.name}: no Day-1 departure before ${R.minutesToLabel(t.hardConstraints.earliestDay1DepartureMinutes)}` });
      if (t.spendingCapPaise < POLICY.groupBudgetPerPersonInr * 100) conflicts.push({ travellerId: t.id, kind: 'hard', detail: `${t.name}: hard cap ${formatInr(t.spendingCapPaise)} is below the group budget envelope ${formatInr(POLICY.groupBudgetPerPersonInr * 100)}` });
    });
    if (!windows.length) conflicts.push({ travellerId: null, kind: 'hard', detail: 'No contiguous window of at least 3 days where every traveller is available' });
    travellers.forEach(t => {
      e.createProposal({
        type: 'preference_interpretation', agent: 'Preference Agent', source: SOURCE.RULE,
        payload: { subjectId: t.id, availableDays: t.availableDates.length, capPaise: t.spendingCapPaise, diet: t.diet, constraints: t.hardConstraintNotes, interests: t.interests },
        summary: `${t.name}: ${t.availableDates.length} available day(s), cap ${formatInr(t.spendingCapPaise)}, ${t.diet}${t.hardConstraintNotes.length ? ', ' + t.hardConstraintNotes.join('; ') : ''}`,
        requiredApprovers: [{ travellerId: t.id, label: `${t.name} (self)` }]
      });
    });
    e.state.preferenceConflicts = conflicts;
    e.trace({ agent: 'Preference Agent', task: 'Normalise preferences & detect conflicts', source: SOURCE.RULE, inputSummary: `${travellers.length} travellers`,
      outputSummary: `${conflicts.filter(c => c.kind === 'hard').length} hard / ${conflicts.filter(c => c.kind === 'soft').length} soft conflicts; ${windows.length} feasible window(s)`,
      decision: 'Each traveller must confirm their interpretation', approvalRequired: 'Each traveller (self)', status: STATUS.AWAITING_APPROVAL });
    return { ok: true, conflicts, windows };
  }

  // ---------- Consensus Agent (deterministic) ----------
  consensusAgent() {
    const e = this.engine;
    const scored = scoreDestinations({ destinations: e.catalog.destinations, travellers: e.activeTravellers(), votes: e.state.votes, calendarDates: e.catalog.calendarDates });
    e.state.scoring = scored;
    e.state.shortlist = scored.filter(s => s.hardFeasible).slice(0, 3).map(s => s.destinationId);
    e.trace({ agent: 'Consensus Agent', task: 'Score & shortlist destinations', source: SOURCE.RULE,
      inputSummary: `${e.activeTravellers().length} travellers, ${Object.keys(e.state.votes).length} votes`,
      outputSummary: scored.map(s => `${s.destinationId} ${s.hardFeasible ? s.score : 'INFEASIBLE'}`).join(' • '),
      decision: `Shortlist: ${e.state.shortlist.join(', ')}`, policyResult: scored.some(s => !s.hardFeasible) ? 'Hard-infeasible options removed' : 'PASS', approvalRequired: 'Group vote', status: STATUS.EXECUTED });
    return { ok: true, scored, shortlist: e.state.shortlist };
  }

  closeVote(actorId) {
    const e = this.engine;
    if (!e.isAdmin(actorId)) return e.deny(actorId, 'CLOSE_VOTE', 'Only the Trip Admin can close the vote');
    const scored = this.consensusAgent().scored;
    const t = tallyVotes(scored, e.state.votes);
    e.state.plan.destinationId = t.winner;
    e.audit('VOTE_CLOSED', { counts: t.counts, majority: t.majority, winner: t.winner, majorityOverridden: t.majorityOverridden }, actorId);
    e.trace({ agent: 'Consensus Agent', task: 'Close group vote', source: SOURCE.RULE, inputSummary: JSON.stringify(t.counts),
      decision: t.majorityOverridden ? `Majority choice "${t.majority}" is hard-infeasible → "${t.winner}" selected (Rule 1: hard constraints override majority)` : `Winner: ${t.winner}`,
      policyResult: t.majorityOverridden ? 'OVERRIDE: hard constraint > majority' : 'PASS', status: STATUS.EXECUTED });
    return { ok: true, ...t };
  }

  // ---------- LLM helper with schema validation, semantic validation, one retry and labelled fallback ----------
  async callLlm({ agent, task, prompt, context, schema, semantic, correlationId }) {
    const e = this.engine;
    if (!this.llm) return { ok: false, reason: 'live-llm-unavailable' };
    let feedback = null;
    for (let attempt = 0; attempt <= POLICY.llmMaxRetries; attempt++) {
      e.state.counters.llmRequests += 1;
      const user = `CONTEXT (JSON):\n${JSON.stringify(context)}\n\nOUTPUT JSON SCHEMA:\n${JSON.stringify(schema)}${feedback ? `\n\nYour previous answer was rejected by the rule engine: ${feedback}. Correct it using only supplied data.` : ''}`;
      const res = await this.llm({ agent, task, system: prompt.system, user, schema, correlationId });
      const log = { agent, task, promptVersion: prompt.version, correlationId, attempt, provider: res.provider, model: res.model, systemPrompt: prompt.system, userPrompt: user, context, rawOutput: res.text ?? null, usage: res.usage || null };
      if (!res.ok) {
        e.state.counters.llmFailures += 1;
        e.audit('LLM_FAILURE', { agent, task, errorType: res.errorType, error: res.error, correlationId }, agent, 'error');
        this.logInteraction?.({ ...log, validation: 'not-run', error: res.error, errorType: res.errorType });
        const transient = ['rate-limit', 'timeout', 'network-error'].includes(res.errorType) || /HTTP 5\d\d/.test(res.error || '');
        if (transient && attempt < POLICY.llmMaxRetries) { await new Promise(r => setTimeout(r, this.retryDelayMs)); continue; }
        return { ok: false, reason: res.errorType || 'provider-error', error: res.error };
      }
      const parsed = parseJsonStrict(res.text);
      const errors = parsed.ok ? validateSchema(parsed.value, schema) : [parsed.error];
      if (!errors.length) errors.push(...semantic(parsed.value).errors);
      e.audit('LLM_RESPONSE', { agent, task, correlationId, attempt, valid: !errors.length, errors: errors.slice(0, 5), model: res.model }, agent, errors.length ? 'rejected' : 'ok');
      this.logInteraction?.({ ...log, validatedOutput: errors.length ? null : parsed.value, validation: errors.length ? 'failed' : 'passed', errors });
      e.trace({ agent, task: `${task} (LLM attempt ${attempt + 1})`, source: SOURCE.LLM, provider: `${res.provider}/${res.model}`, correlationId,
        outputSummary: errors.length ? 'Output rejected' : 'Structured output accepted', policyResult: errors.length ? `FAIL: ${errors.slice(0, 2).join('; ')}` : 'PASS: schema + semantic', status: errors.length ? STATUS.VALIDATION_FAILED : STATUS.PROPOSED });
      if (!errors.length) return { ok: true, value: parsed.value, provider: res.provider, model: res.model };
      feedback = errors.slice(0, 5).join('; ');
    }
    e.state.counters.llmFailures += 1;
    return { ok: false, reason: 'validation-failed', error: feedback };
  }

  schedulerContext() {
    const e = this.engine;
    const travellers = e.activeTravellers();
    return {
      travellers: travellers.map(t => ({ id: t.id, name: t.name, availableDates: t.availableDates, hardConstraints: t.hardConstraintNotes, earliestDay1DepartureMinutes: t.hardConstraints?.earliestDay1DepartureMinutes ?? null, spendingCapInr: t.spendingCapPaise / 100 })),
      calendarDates: e.catalog.calendarDates, durationPolicy: { minDays: POLICY.minTripDays, maxDays: POLICY.maxTripDays },
      flights: e.catalog.flights.map(f => ({ id: f.id, airline: f.airline, outbound: f.outboundTimes, farePerPersonInr: f.farePerPersonPaise / 100 })),
      destination: e.state.plan.destinationId || 'meghalaya'
    };
  }

  // ---------- Scheduler Agent (live LLM) ----------
  async schedulerAgent(actorId) {
    const e = this.engine;
    const correlationId = rid();
    const travellers = e.activeTravellers();
    const vctx = { travellers, flights: e.catalog.flights, minDays: POLICY.minTripDays, maxDays: POLICY.maxTripDays, calendarDates: e.catalog.calendarDates };
    const windows = R.feasibleWindows(travellers, e.catalog.calendarDates, POLICY.minTripDays, POLICY.maxTripDays);
    const llm = await this.callLlm({ agent: 'Scheduler Agent', task: 'Synthesise group travel dates', prompt: PROMPTS.scheduler, context: this.schedulerContext(),
      schema: SCHEMAS.dateSynthesis, semantic: v => R.validateDateProposal(v, vctx), correlationId });
    let proposal, source, provider = null;
    if (llm.ok) { proposal = llm.value; source = SOURCE.LLM; provider = `${llm.provider}/${llm.model}`; }
    else {
      source = SOURCE.FALLBACK;
      proposal = this.deterministicDates(travellers, windows, llm.error || llm.reason);
      proposal.fallbackReason = llm.reason;
    }
    proposal.alternatives = (proposal.alternatives || []).filter(a => /^\d{4}-\d{2}-\d{2}$/.test(a.startDate) && /^\d{4}-\d{2}-\d{2}$/.test(a.endDate));
    const validation = proposal.unresolved ? { valid: false, errors: proposal.conflicts.map(c => c.description) } : R.validateDateProposal(proposal, vctx);
    const p = e.createProposal({
      type: 'travel_dates', agent: 'Scheduler Agent', source, correlationId, validation, payload: { ...proposal, provider },
      summary: proposal.unresolved ? 'No feasible window — unresolved conflicts escalated' : `${proposal.proposedStartDate} → ${proposal.proposedEndDate} (${proposal.tripDurationDays} days), flight ${proposal.recommendedFlightId}`,
      requiredApprovers: [{ role: 'admin', label: 'Trip Admin' }]
    });
    return { ok: true, proposalId: p.id, source, proposal: p };
  }

  deterministicDates(travellers, windows, reason = 'live LLM unavailable') {
    const e = this.engine;
    const flights = e.catalog.flights.filter(f => !R.flightHardConstraintViolations(f, travellers).length).sort((a, b) => a.farePerPersonPaise - b.farePerPersonPaise);
    if (!windows.length) {
      const counts = e.catalog.calendarDates.map(d => ({ d, missing: travellers.filter(t => !t.availableDates.includes(d)) }));
      return { unresolved: true, proposedStartDate: null, proposedEndDate: null, tripDurationDays: 0, recommendedFlightId: '', alternatives: [],
        conflicts: counts.filter(c => c.missing.length).map(c => ({ travellerId: c.missing[0].id, description: `${c.d}: unavailable — ${c.missing.map(m => m.name).join(', ')}` })).slice(0, 10),
        affectedTravellerIds: [...new Set(counts.flatMap(c => c.missing.map(m => m.id)))], tradeOffs: [], justification: 'Deterministic fallback: no contiguous window satisfies every traveller\'s hard availability.', requiredApprovals: ['Trip Admin'] };
    }
    const best = [...windows].sort((a, b) => b.days - a.days || a.startDate.localeCompare(b.startDate))[0];
    return {
      proposedStartDate: best.startDate, proposedEndDate: best.endDate, tripDurationDays: best.days, recommendedFlightId: flights[0]?.id || '',
      alternatives: windows.filter(w => w !== best).slice(0, 3).map(w => ({ startDate: w.startDate, endDate: w.endDate, note: `${w.days}-day window` })),
      conflicts: [], affectedTravellerIds: [], tradeOffs: ['Deterministic fallback picks the longest all-available window and cheapest constraint-safe flight'],
      justification: `FALLBACK (${reason}): longest window where all ${travellers.length} travellers are available; ${flights[0]?.airline || 'no flight'} respects departure constraints.`,
      requiredApprovals: ['Trip Admin']
    };
  }

  // ---------- Payment Agent escalation (deterministic facts + live LLM message) ----------
  async paymentEscalation(proposalId) {
    const e = this.engine;
    const p = e.state.proposals[proposalId];
    if (!p) return;
    const f = p.payload;
    const t = e.person(f.travellerId);
    const amountsInr = [f.capPaise, f.projectedPaise, f.incrementPaise, f.activityCostPaise, f.currentSharePaise, f.newCapPaise, ...f.alternatives.map(a => a.costPerPersonPaise)].map(x => Math.round(x / 100));
    const context = {
      traveller: { id: t.id, name: t.name, diet: t.diet, interests: t.interests }, violation: { rule: f.rule, activity: f.activityTitle, day: f.activityDay },
      figuresInr: { cap: f.capPaise / 100, currentShare: f.currentSharePaise / 100, activityCost: f.activityCostPaise / 100, projected: f.projectedPaise / 100, excess: f.incrementPaise / 100 },
      alternatives: f.alternatives.map(a => ({ id: a.id, title: a.title, costInr: a.costPerPersonPaise / 100 })),
      operationsApprovalNeeded: p.requiredApprovers.some(r => r.role === 'operations')
    };
    const llm = await this.callLlm({ agent: 'Payment Agent', task: 'Personalised budget escalation', prompt: PROMPTS.payment, context, schema: SCHEMAS.budgetEscalation,
      semantic: v => R.validateEscalationOutput(v, { alternativeIds: f.alternatives.map(a => a.id), amountsInr }), correlationId: p.correlationId });
    if (llm.ok) {
      e.attachEscalationMessage(proposalId, { message: llm.value.message, recommendedAlternativeIds: llm.value.recommendedAlternativeIds, source: SOURCE.LLM, provider: `${llm.provider}/${llm.model}` });
    } else {
      const alt = f.alternatives.filter(a => a.id !== 'skip')[0];
      e.attachEscalationMessage(proposalId, {
        source: SOURCE.FALLBACK, recommendedAlternativeIds: alt ? [alt.id] : ['skip'],
        message: `[Fallback template — live LLM unavailable] ${t.name}, adding "${f.activityTitle}" (${formatInr(f.activityCostPaise)}) would take your share to ${formatInr(f.projectedPaise)}, ${formatInr(f.incrementPaise)} over your ${formatInr(f.capPaise)} cap. ${alt ? `"${alt.title}" (${formatInr(alt.costPerPersonPaise)}) fits your budget.` : 'You can skip it to stay within budget.'} Only you can decide.`
      });
    }
  }

  // ---------- Support Agent (live LLM explanation over a fixed option set) ----------
  async supportRecovery() {
    const e = this.engine;
    const d = e.state.disruption;
    if (!d) return;
    const options = e.catalog.recoveryOptions.filter(o => d.options.includes(o.id));
    const context = { disruption: { id: d.id, title: d.title, severity: d.severity, rippleImpact: d.rippleImpact, affectedTravellerId: d.affectedMemberId },
      travellers: e.activeTravellers().map(t => ({ id: t.id, name: t.name, capInr: t.spendingCapPaise / 100 })), options: options.map(o => ({ id: o.id, title: o.title, costPerPersonInr: o.costPerPersonPaise / 100, description: o.description })) };
    const correlationId = rid();
    const llm = await this.callLlm({ agent: 'Support Agent', task: 'Rank disruption recovery options', prompt: PROMPTS.support, context, schema: SCHEMAS.disruptionRecovery,
      semantic: v => R.validateRecoveryOutput(v, options.map(o => o.id)), correlationId });
    if (llm.ok) return e.createRecoveryProposal({ optionId: llm.value.recommendedOptionId, explanation: llm.value.explanation, source: SOURCE.LLM, provider: `${llm.provider}/${llm.model}`, correlationId });
    const cheapest = [...options].sort((a, b) => a.costPerPersonPaise - b.costPerPersonPaise)[0];
    return e.createRecoveryProposal({ optionId: cheapest.id, explanation: `[Fallback rule — live LLM unavailable] Lowest-cost supplied option: ${cheapest.title}.`, source: SOURCE.FALLBACK, correlationId });
  }
}
