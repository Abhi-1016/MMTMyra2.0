// js/agentic/governance-engine.js - Authoritative governed state machine for the Group Trip Orchestrator.
// The same module runs on the Node backend (authoritative, persisted, live mode) and in the browser (labelled
// simulation mode for static hosting). All decision-rights, approvals, guardrails and execution live here, never in UI code.

import { POLICY } from './policy.js';
import { buildCatalog, seedTravellers, seedOperationsUser } from './catalog.js';
import * as R from './rule-engine.js';
import { formatInr } from './money.js';

export const STATUS = Object.freeze({
  PROPOSED: 'PROPOSED', VALIDATION_PENDING: 'VALIDATION_PENDING', VALIDATION_FAILED: 'VALIDATION_FAILED',
  AWAITING_APPROVAL: 'AWAITING_APPROVAL', APPROVED: 'APPROVED', REJECTED: 'REJECTED', EXECUTED: 'EXECUTED',
  ESCALATED: 'ESCALATED', CANCELLED: 'CANCELLED'
});

export const SOURCE = Object.freeze({ LLM: 'live-llm', RULE: 'deterministic-rule', SIM: 'simulation', FALLBACK: 'fallback-simulation', HUMAN: 'human' });

const PLAN_COMMANDS = new Set(['SET_AVAILABILITY', 'SELECT_FLIGHT', 'SELECT_HOTEL', 'SELECT_CAB', 'TOGGLE_ACTIVITY', 'TOGGLE_PREBOOK', 'SET_SPENDING_CAP']);

function simpleHash(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

export const SIMULATION_SIGNER = {
  kind: 'simulation-fnv1a',
  sign: (payload) => `sim-${simpleHash('gto-sim|' + payload)}`,
  verify: (payload, sig) => sig === `sim-${simpleHash('gto-sim|' + payload)}`
};

export class GovernanceEngine {
  constructor({ clock = () => Date.now(), signer = SIMULATION_SIGNER, mode = 'simulation', idPrefix = 'evt' } = {}) {
    this.clock = clock;
    this.signer = signer;
    this.mode = mode;
    this.idPrefix = idPrefix;
    this.catalog = buildCatalog();
    this.reset();
  }

  now() { return this.clock() + (this.state?.clockOffsetMs || 0); }
  nextId(p) { this.state.seq += 1; return `${p}-${String(this.state.seq).padStart(5, '0')}`; }

  reset(actorId = 'system') {
    const t0 = this.clock();
    const travellers = seedTravellers();
    this.state = {
      schemaVersion: 1, policyVersion: POLICY.version, seq: 0, clockOffsetMs: 0,
      tripId: 'GTO-GRP-8942', adminId: 'user-1',
      travellers, operations: seedOperationsUser(),
      lock: { startedAt: t0, deadline: t0 + POLICY.planLockHours * 3600000 },
      killSwitch: { active: false, changedBy: null, changedAt: null, reason: null },
      planVersion: 1,
      plan: {
        destinationId: null, startDate: null, endDate: null, datesApprovedVersion: null,
        flightId: 'fl-del-indigo-best', hotelIds: ['htl-shl-rikynjai', 'htl-sohra-poloorchid'], cabId: 'cab-innova-crysta',
        activitySelections: Object.fromEntries(travellers.map(t => [t.id, this.catalog.dayActivities.filter(a => a.defaultSelected).map(a => a.id)])),
        prebookIds: [], pendingActivities: [], recoverySurchargePaise: 0
      },
      votes: { 'user-1': 'meghalaya', 'user-2': 'meghalaya', 'user-3': 'kashmir', 'user-4': 'kashmir' }, shortlist: null, scoring: null,
      proposals: {},
      paymentApprovals: {},
      bookings: { flight: { status: 'pending' }, hotel: { status: 'pending' }, cab: { status: 'pending' }, activities: { status: 'pending' } },
      wallet: Object.fromEntries(travellers.map(t => [t.id, { debitedPaise: 0, refundedPaise: 0 }])),
      disruption: null,
      trace: [], audit: [],
      counters: { llmRequests: 0, llmFailures: 0, approvalsGranted: 0, approvalsRejected: 0, paymentAttempts: 0, paymentFailures: 0 }
    };
    this.audit('DEMO_RESET', { note: 'Synthetic five-traveller demo initialised' }, actorId);
    this.trace({ agent: 'Orchestrator', task: 'Initialise synthetic demo', source: SOURCE.RULE, decision: 'Seeded 5 synthetic travellers and mock inventory', status: STATUS.EXECUTED });
    return this.state;
  }

  load(state) { this.state = state; return this; }
  snapshot() { return JSON.parse(JSON.stringify({ ...this.state, derived: this.derived() })); }

  // ---------- identity & roles ----------
  person(id) { return id === this.state.operations.id ? this.state.operations : this.state.travellers.find(t => t.id === id); }
  roleOf(id) { return this.person(id)?.role || null; }
  isAdmin(id) { return id === this.state.adminId; }
  isOps(id) { return this.roleOf(id) === 'operations'; }
  activeTravellers() { return this.state.travellers.filter(t => t.invitation === 'accepted'); }

  // ---------- trace & audit ----------
  trace(e) {
    const ev = {
      id: this.nextId(this.idPrefix), correlationId: e.correlationId || null, ts: new Date(this.now()).toISOString(),
      agent: e.agent, task: e.task, inputSummary: e.inputSummary || '', outputSummary: e.outputSummary || '',
      decision: e.decision || '', source: e.source, policyResult: e.policyResult || 'n/a',
      approvalRequired: e.approvalRequired || 'none', approver: e.approver || null, status: e.status, provider: e.provider || null
    };
    this.state.trace.push(ev);
    if (this.state.trace.length > 500) this.state.trace.shift();
    return ev;
  }

  audit(type, details, actorId = 'system', outcome = 'ok') {
    const a = this.state.audit;
    const prevHash = a.length ? a[a.length - 1].hash : 'GENESIS';
    const entry = { seq: a.length + 1, ts: new Date(this.now()).toISOString(), type, actorId, outcome, details, prevHash };
    entry.hash = simpleHash(prevHash + JSON.stringify({ ...entry, hash: undefined }));
    a.push(entry);
    if (this.onAudit) this.onAudit(entry);
    return entry;
  }

  // ---------- lock (Rule 2) ----------
  lockStatus() {
    const now = this.now();
    const { startedAt, deadline } = this.state.lock;
    return { startedAt, deadline, remainingMs: Math.max(0, deadline - now), locked: now >= deadline, now };
  }

  // ---------- derived financials ----------
  computeShares() {
    const { plan } = this.state;
    const c = this.catalog;
    const flight = c.flights.find(f => f.id === plan.flightId);
    const hotels = plan.hotelIds.map(id => c.hotels.find(h => h.id === id)).filter(Boolean);
    const cab = c.cabs.find(x => x.id === plan.cabId);
    const prebook = plan.prebookIds.map(id => c.prebookActivities.find(a => a.id === id)).filter(Boolean);
    const shares = {};
    for (const t of this.activeTravellers()) {
      const acts = (plan.activitySelections[t.id] || []).map(id => c.dayActivities.find(a => a.id === id)).filter(Boolean);
      const items = [];
      if (flight) items.push({ kind: 'flight', id: flight.id, label: flight.airline, paise: flight.farePerPersonPaise });
      hotels.forEach(h => items.push({ kind: 'hotel', id: h.id, label: h.name, paise: h.costPerPersonPaise }));
      if (cab) items.push({ kind: 'cab', id: cab.id, label: cab.name, paise: cab.costPerPersonPaise });
      prebook.forEach(a => items.push({ kind: 'prebook', id: a.id, label: a.title, paise: a.costPerPersonPaise }));
      acts.forEach(a => items.push({ kind: 'activity', id: a.id, label: a.title, paise: a.costPerPersonPaise }));
      if (plan.recoverySurchargePaise) items.push({ kind: 'recovery', id: 'recovery', label: 'Disruption recovery surcharge', paise: plan.recoverySurchargePaise });
      shares[t.id] = { travellerId: t.id, totalPaise: items.reduce((s, i) => s + i.paise, 0), items };
    }
    return shares;
  }

  derived() {
    const shares = this.computeShares();
    return {
      shares, capBreaches: R.capBreaches(shares, this.activeTravellers()), groupBudget: R.groupBudgetCheck(shares, this.activeTravellers()),
      lock: this.lockStatus(), monitoring: this.monitoring(), paymentStatus: this.paymentStatus(shares)
    };
  }

  paymentStatus(shares = this.computeShares()) {
    return Object.fromEntries(this.activeTravellers().map(t => {
      const a = this.state.paymentApprovals[t.id];
      const valid = !!a && a.planVersion === this.state.planVersion && a.amountPaise === shares[t.id].totalPaise &&
        this.signer.verify(this.approvalPayload('payment', t.id, a.planVersion, a.amountPaise), a.signature);
      return [t.id, { approved: valid, stale: !!a && !valid, amountPaise: shares[t.id].totalPaise }];
    }));
  }

  approvalPayload(kind, subjectId, version, amountPaise = 0) { return `${this.state.tripId}|${kind}|${subjectId}|v${version}|${amountPaise}`; }

  // ---------- monitoring (§12) ----------
  monitoring() {
    const M = POLICY.monitoring;
    const audit = this.state.audit;
    const errs = audit.filter(e => e.outcome === 'error').length;
    const c = this.state.counters;
    const invited = this.state.travellers.length;
    const accepted = this.state.travellers.filter(t => t.invitation === 'accepted').length;
    const metric = (name, num, den, threshold, cmp, def) => {
      if (den < M.minSampleSize) return { name, numerator: num, denominator: den, value: null, threshold, status: 'Insufficient data', definition: def };
      const v = num / den;
      const breach = cmp === 'max' ? v > threshold : v < threshold;
      const warnBand = cmp === 'max' ? v > threshold * 0.8 : v < threshold * 1.1;
      return { name, numerator: num, denominator: den, value: v, threshold, status: breach ? 'Critical' : warnBand ? 'Warning' : 'Normal', definition: def };
    };
    return [
      metric('Audit error rate', errs, audit.length, M.auditErrorRateMax, 'max', 'audit entries with outcome=error ÷ all audit entries'),
      metric('Human approval rate', c.approvalsGranted, c.approvalsGranted + c.approvalsRejected, M.approvalRateMin, 'min', 'approved human decisions ÷ all human approve/reject decisions'),
      metric('Invitation acceptance', accepted, invited, M.invitationAcceptanceMin, 'min', 'accepted invitations ÷ invitations sent'),
      metric('Payment failure rate', c.paymentFailures, c.paymentAttempts, M.paymentFailureRateMax, 'max', 'failed simulated payment/booking debits ÷ attempts')
    ];
  }

  // ---------- proposals ----------
  createProposal({ type, payload, source, validation, requiredApprovers, correlationId, agent, summary, status }) {
    // A new proposal of the same type for the same subject supersedes older open ones.
    Object.values(this.state.proposals).forEach(p => {
      if (p.type === type && p.subjectId === (payload.subjectId || null) && [STATUS.AWAITING_APPROVAL, STATUS.ESCALATED, STATUS.VALIDATION_FAILED].includes(p.status)) {
        p.status = STATUS.CANCELLED; p.cancelReason = 'Superseded by newer proposal';
      }
    });
    const id = this.nextId('prop');
    const p = {
      id, type, subjectId: payload.subjectId || null, version: 1, planVersion: this.state.planVersion, payload, source,
      validation: validation || { valid: true, errors: [] }, requiredApprovers, approvals: [],
      status: status || (validation && !validation.valid ? STATUS.VALIDATION_FAILED : STATUS.AWAITING_APPROVAL),
      createdAt: new Date(this.now()).toISOString(), correlationId: correlationId || id, agent, summary
    };
    this.state.proposals[id] = p;
    this.audit('PROPOSAL_CREATED', { proposalId: id, type, source, status: p.status, validationErrors: p.validation.errors }, agent || 'system');
    this.trace({
      agent, task: `Create ${type} proposal`, source, correlationId: p.correlationId, outputSummary: summary,
      decision: p.status === STATUS.VALIDATION_FAILED ? 'Blocked by rule engine' : 'Submitted for human approval',
      policyResult: p.validation.valid ? 'PASS' : `FAIL: ${p.validation.errors.slice(0, 2).join('; ')}`,
      approvalRequired: requiredApprovers.map(r => r.label).join(' + '), status: p.status
    });
    return p;
  }

  canApprove(actorId, p, req) {
    if (req.travellerId) return actorId === req.travellerId;
    if (req.role === 'admin') return this.isAdmin(actorId);
    if (req.role === 'operations') return this.isOps(actorId);
    return false;
  }

  // ---------- command dispatch (server-side authorization independent of UI) ----------
  dispatch(actorId, type, payload = {}) {
    const actor = this.person(actorId);
    if (!actor) return this.deny(actorId, type, 'Unknown actor');
    if (PLAN_COMMANDS.has(type) && this.lockStatus().locked && !payload.__amendment) {
      return this.createAmendment(actorId, type, payload);
    }
    const handler = this[`cmd_${type}`];
    if (!handler) return this.deny(actorId, type, `Unknown command ${type}`);
    try {
      return handler.call(this, actor, payload);
    } catch (err) {
      this.audit('COMMAND_ERROR', { type, error: String(err.message || err) }, actorId, 'error');
      return { ok: false, error: String(err.message || err) };
    }
  }

  deny(actorId, type, reason, extra = {}) {
    this.audit('AUTHORIZATION_DENIED', { command: type, reason, ...extra }, actorId, 'denied');
    this.trace({ agent: 'Orchestrator', task: `Guardrail: ${type}`, source: SOURCE.RULE, decision: reason, policyResult: 'BLOCKED', status: STATUS.REJECTED, approver: actorId });
    return { ok: false, error: reason, denied: true };
  }

  planChanged(actorId, why) {
    this.state.planVersion += 1;
    let invalidated = 0;
    Object.values(this.state.proposals).forEach(p => {
      if (['booking_authorization', 'recovery'].includes(p.type) && [STATUS.AWAITING_APPROVAL, STATUS.APPROVED].includes(p.status) && p.planVersion < this.state.planVersion) {
        p.status = STATUS.CANCELLED; p.cancelReason = `Invalidated by material change (plan v${this.state.planVersion})`; invalidated += 1;
      }
    });
    const stale = Object.values(this.state.paymentApprovals).filter(a => a.planVersion < this.state.planVersion).length;
    this.audit('PLAN_VERSION_INCREMENTED', { planVersion: this.state.planVersion, reason: why, invalidatedProposals: invalidated, stalePaymentApprovals: stale }, actorId);
    this.trace({ agent: 'Payment Agent', task: 'Recalculate shares after material change', source: SOURCE.RULE, inputSummary: why,
      decision: `Plan v${this.state.planVersion}; ${stale} payment approval(s) now require re-consent`, policyResult: 'Approvals bound to plan version', status: STATUS.EXECUTED });
  }

  createAmendment(actorId, type, payload) {
    const p = this.createProposal({
      type: 'amendment', payload: { command: type, args: payload, requestedBy: actorId }, source: SOURCE.HUMAN, agent: 'Orchestrator',
      summary: `Post-lock amendment requested: ${type}`, requiredApprovers: [{ role: 'admin', label: 'Trip Admin' }, { role: 'operations', label: 'Operations' }]
    });
    return { ok: false, locked: true, error: '72-hour planning window has closed. A governed amendment proposal was created and needs Trip Admin + Operations approval.', proposalId: p.id };
  }

  // --- traveller self-service inputs ---
  cmd_SET_AVAILABILITY(actor, { travellerId = actor.id, dates }) {
    if (travellerId !== actor.id) return this.deny(actor.id, 'SET_AVAILABILITY', 'Travellers may only edit their own availability');
    const t = this.person(travellerId);
    const valid = (dates || []).filter(d => this.catalog.calendarDates.includes(d)).sort();
    t.availableDates = valid;
    t.interpretationConfirmed = false;
    this.audit('AVAILABILITY_UPDATED', { travellerId, days: valid.length }, actor.id);
    this.planChanged(actor.id, `${t.name} changed availability`);
    return { ok: true };
  }

  cmd_SET_SPENDING_CAP(actor, { travellerId = actor.id, capInr }) {
    if (travellerId !== actor.id) return this.deny(actor.id, 'SET_SPENDING_CAP', 'Only the traveller can change their own spending cap (agents and admins cannot)');
    const cap = Math.round(Number(capInr));
    if (!Number.isFinite(cap) || cap < 1000 || cap > 500000) return { ok: false, error: 'Cap must be between ₹1,000 and ₹5,00,000' };
    actor.spendingCapPaise = cap * 100;
    this.audit('SPENDING_CAP_SET', { travellerId, capInr: cap }, actor.id);
    this.planChanged(actor.id, `${actor.name} set spending cap to ${formatInr(cap * 100)}`);
    return { ok: true };
  }

  cmd_RESPOND_INVITATION(actor, { accept }) {
    if (actor.role === 'operations') return this.deny(actor.id, 'RESPOND_INVITATION', 'Operations is not a traveller');
    actor.invitation = accept ? 'accepted' : 'declined';
    this.audit('INVITATION_RESPONSE', { travellerId: actor.id, accepted: !!accept }, actor.id);
    this.planChanged(actor.id, `${actor.name} ${accept ? 'joined' : 'declined'} the trip`);
    return { ok: true };
  }

  cmd_CAST_VOTE(actor, { destinationId }) {
    if (actor.role === 'operations') return this.deny(actor.id, 'CAST_VOTE', 'Operations cannot vote');
    if (!this.catalog.destinations.some(d => d.id === destinationId)) return { ok: false, error: 'Unknown destination' };
    this.state.votes[actor.id] = destinationId;
    this.audit('VOTE_CAST', { travellerId: actor.id, destinationId }, actor.id);
    this.trace({ agent: 'Consensus Agent', task: 'Record vote', source: SOURCE.HUMAN, approver: actor.id, decision: `${actor.name} voted ${destinationId}`, status: STATUS.EXECUTED });
    return { ok: true };
  }

  // --- generic approval ---
  cmd_APPROVE(actor, { proposalId, version, comment }) { return this.decide(actor, proposalId, version, true, comment); }
  cmd_REJECT(actor, { proposalId, version, comment }) { return this.decide(actor, proposalId, version, false, comment); }

  decide(actor, proposalId, version, approve, comment) {
    const p = this.state.proposals[proposalId];
    if (!p) return { ok: false, error: 'Unknown proposal' };
    if (![STATUS.AWAITING_APPROVAL, STATUS.ESCALATED].includes(p.status)) return this.deny(actor.id, approve ? 'APPROVE' : 'REJECT', `Proposal is ${p.status}; it cannot be decided`);
    if (version != null && Number(version) !== p.version) return this.deny(actor.id, 'APPROVE', 'Stale proposal version');
    const req = p.requiredApprovers.find(r => this.canApprove(actor.id, p, r) && !p.approvals.some(a => a.requirement === r.label));
    if (!req) return this.deny(actor.id, approve ? 'APPROVE' : 'REJECT', `${actor.name} holds no outstanding decision right on this ${p.type} proposal`, { proposalId });
    if (!approve) {
      p.status = STATUS.REJECTED; p.rejectedBy = actor.id; p.comment = comment || null;
      this.state.counters.approvalsRejected += 1;
      this.audit('PROPOSAL_REJECTED', { proposalId, type: p.type, comment }, actor.id);
      this.trace({ agent: 'Human', task: `Reject ${p.type}`, source: SOURCE.HUMAN, approver: actor.id, correlationId: p.correlationId, decision: 'Rejected', status: STATUS.REJECTED });
      this.onRejected(p, actor);
      return { ok: true, proposal: p };
    }
    const signature = this.signer.sign(this.approvalPayload(p.type, p.id, p.version, p.payload.amountPaise || 0) + `|${actor.id}`);
    p.approvals.push({ approverId: actor.id, requirement: req.label, at: new Date(this.now()).toISOString(), signature });
    this.state.counters.approvalsGranted += 1;
    this.audit('PROPOSAL_APPROVAL_RECORDED', { proposalId, type: p.type, requirement: req.label }, actor.id);
    this.trace({ agent: 'Human', task: `Approve ${p.type}`, source: SOURCE.HUMAN, approver: actor.id, correlationId: p.correlationId, decision: `${req.label} approved`, status: STATUS.APPROVED });
    if (p.requiredApprovers.every(r => p.approvals.some(a => a.requirement === r.label))) {
      p.status = STATUS.APPROVED;
      this.onApproved(p, actor);
    }
    return { ok: true, proposal: p };
  }

  onApproved(p, actor) {
    const s = this.state;
    if (p.type === 'travel_dates') {
      s.plan.startDate = p.payload.proposedStartDate; s.plan.endDate = p.payload.proposedEndDate; s.plan.datesApprovedVersion = p.id;
      if (p.payload.recommendedFlightId) s.plan.flightId = p.payload.recommendedFlightId;
      this.planChanged(actor.id, `Admin approved travel dates ${p.payload.proposedStartDate} → ${p.payload.proposedEndDate}`);
    } else if (p.type === 'preference_interpretation') {
      const t = this.person(p.subjectId); if (t) t.interpretationConfirmed = true;
    } else if (p.type === 'destination_shortlist') {
      s.plan.destinationId = p.payload.winnerId;
    } else if (p.type === 'budget_escalation') {
      const { travellerId, activityId, newCapPaise } = p.payload;
      const t = this.person(travellerId);
      t.spendingCapPaise = Math.max(t.spendingCapPaise, newCapPaise);
      s.plan.pendingActivities = s.plan.pendingActivities.filter(x => !(x.travellerId === travellerId && x.activityId === activityId));
      const sel = s.plan.activitySelections[travellerId] || (s.plan.activitySelections[travellerId] = []);
      if (!sel.includes(activityId)) sel.push(activityId);
      this.audit('SPENDING_CAP_RAISED_BY_TRAVELLER', { travellerId, newCapInr: newCapPaise / 100, viaProposal: p.id }, travellerId);
      this.planChanged(travellerId, `${t.name} consented to ${formatInr(p.payload.incrementPaise)} extra for ${p.payload.activityTitle}`);
    } else if (p.type === 'recovery') {
      s.plan.recoverySurchargePaise = p.payload.costPerPersonPaise;
      s.disruption = { ...s.disruption, status: 'recovered', appliedOptionId: p.payload.optionId };
      this.trace({ agent: 'Support Agent', task: 'Apply approved recovery', source: SOURCE.RULE, correlationId: p.correlationId, decision: p.payload.optionId, status: STATUS.EXECUTED });
      p.status = STATUS.EXECUTED;
      this.planChanged(actor.id, `Recovery option ${p.payload.optionId} applied`);
    } else if (p.type === 'refund') {
      const w = s.wallet[p.payload.travellerId]; if (w) w.refundedPaise += p.payload.amountPaise;
      p.status = STATUS.EXECUTED;
      this.audit('REFUND_EXECUTED', { travellerId: p.payload.travellerId, amountInr: p.payload.amountPaise / 100 }, actor.id);
    } else if (p.type === 'amendment') {
      p.status = STATUS.EXECUTED;
      this.dispatch(p.payload.requestedBy, p.payload.command, { ...p.payload.args, __amendment: true });
    }
  }

  onRejected(p) {
    if (p.type === 'budget_escalation') {
      const { travellerId, activityId } = p.payload;
      this.state.plan.pendingActivities = this.state.plan.pendingActivities.filter(x => !(x.travellerId === travellerId && x.activityId === activityId));
      this.audit('ACTIVITY_NOT_CONFIRMED', { travellerId, activityId, reason: 'Traveller rejected budget escalation' }, travellerId);
    }
  }

  // --- plan selections ---
  cmd_SELECT_FLIGHT(actor, { flightId }) {
    if (!this.isAdmin(actor.id)) return this.deny(actor.id, 'SELECT_FLIGHT', 'Only the Trip Admin can change the group flight');
    const fl = this.catalog.flights.find(f => f.id === flightId);
    if (!fl) return { ok: false, error: 'Unknown flight' };
    const v = R.flightHardConstraintViolations(fl, this.activeTravellers());
    if (v.length) return this.deny(actor.id, 'SELECT_FLIGHT', `Hard constraint overrides selection: ${v[0].detail}`);
    this.state.plan.flightId = flightId;
    this.planChanged(actor.id, `Flight changed to ${fl.airline}`);
    return { ok: true };
  }

  cmd_SELECT_HOTEL(actor, { locationIndex, hotelId }) {
    if (!this.isAdmin(actor.id)) return this.deny(actor.id, 'SELECT_HOTEL', 'Only the Trip Admin can change group hotels');
    const h = this.catalog.hotels.find(x => x.id === hotelId && x.locationIndex === Number(locationIndex));
    if (!h) return { ok: false, error: 'Unknown hotel for that location' };
    this.state.plan.hotelIds[h.locationIndex] = hotelId;
    this.planChanged(actor.id, `Hotel for location ${h.locationIndex + 1} changed to ${h.name}`);
    return { ok: true };
  }

  cmd_SELECT_CAB(actor, { cabId }) {
    if (!this.isAdmin(actor.id)) return this.deny(actor.id, 'SELECT_CAB', 'Only the Trip Admin can change the cab');
    if (!this.catalog.cabs.some(c => c.id === cabId)) return { ok: false, error: 'Unknown cab' };
    this.state.plan.cabId = cabId;
    this.planChanged(actor.id, `Cab changed to ${cabId}`);
    return { ok: true };
  }

  cmd_TOGGLE_PREBOOK(actor, { activityId }) {
    if (!this.isAdmin(actor.id)) return this.deny(actor.id, 'TOGGLE_PREBOOK', 'Only the Trip Admin can change group pre-bookings');
    if (!this.catalog.prebookActivities.some(a => a.id === activityId)) return { ok: false, error: 'Unknown activity' };
    const ids = this.state.plan.prebookIds;
    const i = ids.indexOf(activityId);
    if (i >= 0) ids.splice(i, 1); else ids.push(activityId);
    const breaches = R.capBreaches(this.computeShares(), this.activeTravellers());
    if (i < 0 && breaches.length) {
      ids.splice(ids.indexOf(activityId), 1);
      return this.deny(actor.id, 'TOGGLE_PREBOOK', `Group pre-booking would breach individual cap for ${breaches.map(b => b.travellerName).join(', ')}; majority/admin choice cannot override individual financial consent`);
    }
    this.planChanged(actor.id, `Pre-booking ${activityId} ${i >= 0 ? 'removed' : 'added'}`);
    return { ok: true };
  }

  // Activity choices are personal. A choice that breaches the traveller's own cap is held (not confirmed) and escalated.
  cmd_TOGGLE_ACTIVITY(actor, { travellerId = actor.id, activityId }) {
    if (travellerId !== actor.id) return this.deny(actor.id, 'TOGGLE_ACTIVITY', 'Travellers may only change their own activity selections');
    const act = this.catalog.dayActivities.find(a => a.id === activityId);
    if (!act) return { ok: false, error: 'Unknown activity' };
    const sel = this.state.plan.activitySelections[travellerId] || (this.state.plan.activitySelections[travellerId] = []);
    const i = sel.indexOf(activityId);
    if (i >= 0) { sel.splice(i, 1); this.planChanged(actor.id, `${actor.name} removed ${act.title}`); return { ok: true, removed: true }; }
    sel.push(activityId);
    const breach = R.capBreaches(this.computeShares(), this.activeTravellers()).find(b => b.travellerId === travellerId);
    if (!breach) { this.planChanged(actor.id, `${actor.name} added ${act.title}`); return { ok: true, added: true }; }
    sel.splice(sel.indexOf(activityId), 1);
    const esc = this.buildBudgetEscalation(actor, act, breach);
    return { ok: true, escalated: true, proposalId: esc.id, followUp: { task: 'budget_escalation_message', proposalId: esc.id } };
  }

  buildBudgetEscalation(t, act, breach) {
    const shares = this.computeShares();
    const currentPaise = shares[t.id].totalPaise;
    const headroomPaise = t.spendingCapPaise - currentPaise;
    const alternatives = this.catalog.dayActivities
      .filter(a => a.day === act.day && a.id !== act.id && !(this.state.plan.activitySelections[t.id] || []).includes(a.id) && a.costPerPersonPaise <= Math.max(0, headroomPaise))
      .sort((a, b) => a.costPerPersonPaise - b.costPerPersonPaise).slice(0, 3)
      .map(a => ({ id: a.id, title: a.title, costPerPersonPaise: a.costPerPersonPaise }));
    alternatives.push({ id: 'skip', title: `Skip this activity (stay within ${formatInr(t.spendingCapPaise)})`, costPerPersonPaise: 0 });
    const incrementPaise = breach.excessPaise;
    const newCapPaise = breach.projectedPaise;
    const needsOps = R.requiresOperationsApproval(incrementPaise);
    this.state.plan.pendingActivities.push({ travellerId: t.id, activityId: act.id });
    const facts = {
      subjectId: t.id, travellerId: t.id, travellerName: t.name, activityId: act.id, activityTitle: act.title, activityDay: act.day,
      activityCostPaise: act.costPerPersonPaise, capPaise: t.spendingCapPaise, currentSharePaise: currentPaise, projectedPaise: breach.projectedPaise,
      incrementPaise, newCapPaise, amountPaise: incrementPaise, alternatives, rule: 'INDIVIDUAL_SPENDING_CAP', message: null, messageSource: null
    };
    this.trace({ agent: 'Payment Agent', task: 'Detect individual budget violation', source: SOURCE.RULE,
      inputSummary: `${t.name}: cap ${formatInr(t.spendingCapPaise)}, adding ${act.title} (${formatInr(act.costPerPersonPaise)})`,
      outputSummary: `Projected ${formatInr(breach.projectedPaise)}; excess ${formatInr(incrementPaise)}; ${alternatives.length - 1} in-budget alternative(s)`,
      decision: 'Activity held — not confirmed', policyResult: 'FAIL: Rule 3 individual spending cap', status: STATUS.ESCALATED });
    return this.createProposal({
      type: 'budget_escalation', payload: facts, source: SOURCE.RULE, agent: 'Payment Agent', status: STATUS.ESCALATED,
      summary: `${t.name} would exceed cap by ${formatInr(incrementPaise)} (${act.title})`,
      requiredApprovers: [{ travellerId: t.id, label: `${t.name} (affected traveller)` }, ...(needsOps ? [{ role: 'operations', label: 'Operations (above threshold)' }] : [])]
    });
  }

  attachEscalationMessage(proposalId, { message, recommendedAlternativeIds, source, provider, correlationId }) {
    const p = this.state.proposals[proposalId];
    if (!p) return;
    p.payload.message = message; p.payload.recommendedAlternativeIds = recommendedAlternativeIds || []; p.payload.messageSource = source;
    this.trace({ agent: 'Payment Agent', task: 'Compose budget escalation message', source, provider, correlationId: correlationId || p.correlationId,
      outputSummary: message.slice(0, 140), decision: 'Awaiting affected traveller decision', policyResult: 'PASS: semantic + amount validation',
      approvalRequired: p.requiredApprovers.map(r => r.label).join(' + '), status: STATUS.ESCALATED });
  }

  // --- payments (each traveller approves their own share; Rule: admin cannot approve others) ---
  cmd_APPROVE_PAYMENT_SHARE(actor, { travellerId = actor.id, planVersion, amountInr }) {
    if (travellerId !== actor.id) return this.deny(actor.id, 'APPROVE_PAYMENT_SHARE', 'Only the traveller can approve their own payment share (admin/majority cannot)');
    const share = this.computeShares()[actor.id];
    if (!share) return { ok: false, error: 'Traveller not active on this trip' };
    if (Number(planVersion) !== this.state.planVersion) return this.deny(actor.id, 'APPROVE_PAYMENT_SHARE', `Stale plan version v${planVersion}; current is v${this.state.planVersion}`);
    if (Math.round(Number(amountInr) * 100) !== share.totalPaise) return this.deny(actor.id, 'APPROVE_PAYMENT_SHARE', `Amount mismatch: approving ${formatInr(Math.round(Number(amountInr) * 100))} but share is ${formatInr(share.totalPaise)}`);
    if (share.totalPaise > actor.spendingCapPaise) return this.deny(actor.id, 'APPROVE_PAYMENT_SHARE', 'Share exceeds traveller spending cap');
    const signature = this.signer.sign(this.approvalPayload('payment', actor.id, this.state.planVersion, share.totalPaise));
    this.state.paymentApprovals[actor.id] = { planVersion: this.state.planVersion, amountPaise: share.totalPaise, at: new Date(this.now()).toISOString(), signature };
    this.state.counters.approvalsGranted += 1;
    this.audit('PAYMENT_SHARE_APPROVED', { travellerId: actor.id, amountInr: share.totalPaise / 100, planVersion: this.state.planVersion }, actor.id);
    this.trace({ agent: 'Human', task: 'Approve own payment share', source: SOURCE.HUMAN, approver: actor.id, decision: `${formatInr(share.totalPaise)} authorised for plan v${this.state.planVersion}`, status: STATUS.APPROVED });
    return { ok: true };
  }

  // --- execution (Booking Agent) ---
  cmd_EXECUTE_BOOKING(actor, { type }) {
    const s = this.state;
    if (!this.isAdmin(actor.id)) return this.deny(actor.id, 'EXECUTE_BOOKING', 'Only the Trip Admin can instruct the Booking Agent');
    if (!POLICY.bookingDependencies[type]) return { ok: false, error: 'Unknown booking type' };
    if (s.killSwitch.active) return this.deny(actor.id, 'EXECUTE_BOOKING', 'Autonomous execution is paused (kill switch active)');
    if (s.bookings[type].status === 'booked') return { ok: false, error: `${type} already booked` };
    if (!s.plan.datesApprovedVersion) return this.deny(actor.id, 'EXECUTE_BOOKING', 'Travel dates have not been approved by the Trip Admin');
    const depErr = R.bookingDependencyErrors(type, s.bookings);
    if (depErr.length) return this.deny(actor.id, 'EXECUTE_BOOKING', depErr[0]);
    if (s.plan.pendingActivities.length) return this.deny(actor.id, 'EXECUTE_BOOKING', 'Unresolved budget escalations must be decided by the affected travellers first');
    const shares = this.computeShares();
    const pay = this.paymentStatus(shares);
    const missing = Object.entries(pay).filter(([, v]) => !v.approved).map(([id]) => this.person(id).name);
    if (missing.length) return this.deny(actor.id, 'EXECUTE_BOOKING', `Individual payment consent missing or stale for: ${missing.join(', ')}`);
    const items = Object.values(shares).flatMap(sh => sh.items.filter(i => this.itemBelongsTo(type, i.kind)).map(i => ({ travellerId: sh.travellerId, ...i })));
    const amountPaise = items.reduce((x, i) => x + i.paise, 0);
    s.counters.paymentAttempts += 1;
    for (const it of items) {
      const w = s.wallet[it.travellerId];
      const approved = s.paymentApprovals[it.travellerId].amountPaise;
      if (w.debitedPaise + it.paise > approved) {
        s.counters.paymentFailures += 1;
        return this.deny(actor.id, 'EXECUTE_BOOKING', `Debit for ${this.person(it.travellerId).name} would exceed their approved amount`);
      }
    }
    items.forEach(it => { s.wallet[it.travellerId].debitedPaise += it.paise; });
    const ref = `SIM-${type.toUpperCase().slice(0, 3)}-${String(s.seq + 1001)}`;
    s.bookings[type] = { status: 'booked', ref, amountPaise, planVersion: s.planVersion, at: new Date(this.now()).toISOString(), simulated: true };
    this.audit('BOOKING_EXECUTED', { type, ref, amountInr: amountPaise / 100, planVersion: s.planVersion, simulated: true }, 'booking-agent');
    this.trace({ agent: 'Booking Agent', task: `Execute ${type} booking`, source: SOURCE.SIM, approver: actor.id,
      inputSummary: `Plan v${s.planVersion}; all ${Object.keys(pay).length} payment consents valid`, outputSummary: `${ref} • ${formatInr(amountPaise)} debited from simulated Group Wallet`,
      decision: 'Executed (simulated inventory)', policyResult: 'PASS: kill switch off, dependencies met, consents match version', status: STATUS.EXECUTED });
    return { ok: true, booking: s.bookings[type] };
  }

  itemBelongsTo(type, kind) {
    return (type === 'flight' && kind === 'flight') || (type === 'hotel' && kind === 'hotel') || (type === 'cab' && kind === 'cab') ||
      (type === 'activities' && ['activity', 'prebook'].includes(kind));
  }

  cmd_SKIP_BOOKING(actor, { type }) {
    if (!this.isAdmin(actor.id)) return this.deny(actor.id, 'SKIP_BOOKING', 'Only the Trip Admin can skip a booking step');
    if (!POLICY.bookingDependencies[type]) return { ok: false, error: 'Unknown booking type' };
    this.state.bookings[type] = { status: 'skipped', at: new Date(this.now()).toISOString() };
    this.audit('BOOKING_SKIPPED', { type }, actor.id);
    return { ok: true };
  }

  // --- kill switch ---
  cmd_SET_KILL_SWITCH(actor, { active, reason }) {
    if (!this.isAdmin(actor.id) && !this.isOps(actor.id)) return this.deny(actor.id, 'SET_KILL_SWITCH', 'Only the Trip Admin or Operations can pause/resume autonomous execution');
    const ks = this.state.killSwitch;
    ks.active = !!active; ks.changedBy = actor.id; ks.changedAt = new Date(this.now()).toISOString(); ks.reason = reason || null;
    this.audit(active ? 'KILL_SWITCH_ACTIVATED' : 'KILL_SWITCH_DEACTIVATED', { reason: reason || null }, actor.id);
    this.trace({ agent: 'Human', task: active ? 'Pause autonomous execution' : 'Resume autonomous execution', source: SOURCE.HUMAN, approver: actor.id,
      decision: active ? 'All autonomous bookings, payments and itinerary changes blocked' : 'Autonomous execution resumed', status: STATUS.EXECUTED });
    return { ok: true };
  }

  // --- disruptions & refunds ---
  cmd_TRIGGER_DISRUPTION(actor, { scenarioId }) {
    if (!this.isAdmin(actor.id) && !this.isOps(actor.id)) return this.deny(actor.id, 'TRIGGER_DISRUPTION', 'Only admin/operations can inject a simulated disruption');
    const d = this.catalog.disruptions.find(x => x.id === scenarioId);
    if (!d) return { ok: false, error: 'Unknown scenario' };
    this.state.disruption = { ...d, status: 'detected', detectedAt: new Date(this.now()).toISOString(), simulated: true };
    this.audit('DISRUPTION_DETECTED', { scenarioId, simulated: true }, actor.id);
    this.trace({ agent: 'Support Agent', task: 'Detect disruption', source: SOURCE.SIM, outputSummary: d.title, decision: 'Recovery analysis required', status: STATUS.ESCALATED });
    return { ok: true, followUp: { task: 'disruption_recovery', scenarioId } };
  }

  createRecoveryProposal({ optionId, explanation, source, provider, correlationId }) {
    const d = this.state.disruption;
    const opt = this.catalog.recoveryOptions.find(o => o.id === optionId);
    const totalPaise = opt.costPerPersonPaise * this.activeTravellers().length;
    const needsOps = R.requiresOperationsApproval(totalPaise);
    return this.createProposal({
      type: 'recovery', payload: { optionId, title: opt.title, explanation, costPerPersonPaise: opt.costPerPersonPaise, amountPaise: totalPaise, scenarioId: d?.id },
      source, agent: 'Support Agent', correlationId, summary: `${opt.title} — ${formatInr(totalPaise)} total`,
      requiredApprovers: [{ role: 'admin', label: 'Trip Admin (material change)' }, ...(needsOps ? [{ role: 'operations', label: 'Operations (above threshold)' }] : [])]
    });
  }

  cmd_REQUEST_REFUND(actor, { amountInr, reason }) {
    if (actor.role === 'operations') return this.deny(actor.id, 'REQUEST_REFUND', 'Operations cannot request refunds on behalf of travellers');
    const amountPaise = Math.round(Number(amountInr) * 100);
    const w = this.state.wallet[actor.id];
    if (!(amountPaise > 0) || amountPaise > w.debitedPaise - w.refundedPaise) return { ok: false, error: 'Refund exceeds amount debited' };
    const needsOps = R.requiresOperationsApproval(amountPaise);
    const p = this.createProposal({
      type: 'refund', payload: { subjectId: actor.id, travellerId: actor.id, amountPaise, reason: reason || null }, source: SOURCE.RULE, agent: 'Support Agent',
      summary: `${actor.name} refund ${formatInr(amountPaise)}`,
      requiredApprovers: needsOps ? [{ role: 'operations', label: 'Operations (above threshold)' }] : [{ role: 'admin', label: 'Trip Admin' }]
    });
    return { ok: true, proposalId: p.id };
  }

  cmd_ADVANCE_DEMO_CLOCK(actor, { hours }) {
    if (!this.isAdmin(actor.id)) return this.deny(actor.id, 'ADVANCE_DEMO_CLOCK', 'Only the Trip Admin can advance the demo clock');
    const h = Math.max(0, Math.min(200, Number(hours) || 0));
    this.state.clockOffsetMs += h * 3600000;
    this.audit('DEMO_CLOCK_ADVANCED', { hours: h, simulated: true }, actor.id);
    return { ok: true };
  }

  cmd_RESET_DEMO(actor) {
    if (!this.isAdmin(actor.id) && !this.isOps(actor.id)) return this.deny(actor.id, 'RESET_DEMO', 'Only admin/operations can reset the demo');
    this.reset(actor.id);
    return { ok: true };
  }
}
