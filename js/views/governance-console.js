// js/views/governance-console.js - Governance Console: approvals inbox, agent workflows, trace, audit, monitoring and agent specs.
// Every button issues a command to the governance client; authorization is enforced by the engine (backend in live mode).
import { governance } from '../agentic/client.js';
import { buildCatalog } from '../agentic/catalog.js';

const catalog = buildCatalog();
const inr = (paise) => '₹' + Math.round((paise || 0) / 100).toLocaleString('en-IN');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TABS = [['approvals', 'Approvals'], ['workflows', 'Agent Workflows'], ['trace', 'Agent Trace'], ['monitoring', 'Monitoring'], ['audit', 'Audit Log'], ['agents', 'Agents']];
const TRACE_FILTERS = [['all', 'All agents'], ['llm', 'LLM actions'], ['rule', 'Rule engine'], ['human', 'Human approvals'], ['exceptions', 'Exceptions'], ['executed', 'Executed']];
const ui = { open: false, tab: 'approvals', traceFilter: 'all', traceAgent: 'all' };

export function openGovernanceConsole(tab) { ui.open = true; if (tab) ui.tab = tab; renderGovernanceConsole(); }
export function closeGovernanceConsole() { ui.open = false; renderGovernanceConsole(); }

function name(id) { return governance.person(id)?.name || id || '—'; }

export function formatCountdown(ms) {
  if (ms <= 0) return 'Plan locked';
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000);
  return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

export function filterTrace(trace, filter, agent = 'all') {
  return trace.filter(t => {
    if (agent !== 'all' && t.agent !== agent) return false;
    switch (filter) {
      case 'llm': return t.source === 'live-llm' || t.source === 'fallback-simulation';
      case 'rule': return t.source === 'deterministic-rule';
      case 'human': return t.source === 'human';
      case 'exceptions': return ['VALIDATION_FAILED', 'ESCALATED', 'REJECTED', 'CANCELLED'].includes(t.status) || /^FAIL/.test(t.policyResult || '');
      case 'executed': return t.status === 'EXECUTED';
      default: return true;
    }
  });
}

function canActOn(p, actorId) {
  const s = governance.state;
  return p.requiredApprovers.some(r => !p.approvals.some(a => a.requirement === r.label) &&
    (r.travellerId ? r.travellerId === actorId : r.role === 'admin' ? actorId === s.adminId : r.role === 'operations' && actorId === s.operations.id));
}

function proposalBody(p) {
  const d = p.payload || {};
  if (p.type === 'travel_dates') return `
    <div class="gov-kv"><b>Window</b> ${esc(d.proposedStartDate)} → ${esc(d.proposedEndDate)} (${esc(d.tripDurationDays)} days)</div>
    <div class="gov-kv"><b>Flight</b> ${esc(d.recommendedFlightId)}</div>
    <div class="gov-kv"><b>Justification</b> ${esc(d.justification)}</div>
    ${(d.conflicts || []).length ? `<div class="gov-kv"><b>Conflicts</b> ${d.conflicts.map(c => `${esc(name(c.travellerId))}: ${esc(c.description)}`).join('<br>')}</div>` : ''}
    ${(d.tradeOffs || []).length ? `<div class="gov-kv"><b>Trade-offs</b> ${d.tradeOffs.map(esc).join('<br>')}</div>` : ''}
    ${(d.alternatives || []).length ? `<div class="gov-kv"><b>Alternatives</b> ${d.alternatives.map(a => `${esc(a.startDate)} → ${esc(a.endDate)}`).join(', ')}</div>` : ''}`;
  if (p.type === 'budget_escalation') return `
    <div class="gov-kv"><b>Rule</b> Individual spending cap (deterministic)</div>
    <div class="gov-kv"><b>Activity</b> ${esc(d.activityTitle)} (Day ${esc(d.activityDay)}, ${inr(d.activityCostPaise)})</div>
    <div class="gov-kv"><b>Cap → projected</b> ${inr(d.capPaise)} → ${inr(d.projectedPaise)} · <b>excess ${inr(d.incrementPaise)}</b></div>
    <div class="gov-kv"><b>Message</b> ${d.message ? esc(d.message) : '<i>Payment Agent drafting…</i>'} ${d.messageSource ? `<span class="gov-src gov-src-${esc(d.messageSource)}">${esc(d.messageSource)}</span>` : ''}</div>
    <div class="gov-kv"><b>In-budget alternatives</b> ${(d.alternatives || []).map(a => `<button class="gov-mini" data-gov-alt="${esc(a.id)}" data-gov-prop="${esc(p.id)}">${esc(a.title)}${a.costPerPersonPaise ? ' · ' + inr(a.costPerPersonPaise) : ''}</button>`).join(' ')}</div>`;
  return `<pre class="gov-pre">${esc(JSON.stringify(d, null, 2)).slice(0, 1200)}</pre>`;
}

function renderApprovals(s, actorId) {
  const all = Object.values(s.proposals).slice().reverse();
  const open = all.filter(p => ['AWAITING_APPROVAL', 'ESCALATED', 'VALIDATION_FAILED'].includes(p.status));
  const closed = all.filter(p => !open.includes(p)).slice(0, 12);
  const card = (p) => `
    <div class="gov-card gov-status-${esc(p.status)}">
      <div class="gov-card-head"><span class="gov-tag">${esc(p.type)}</span><span class="gov-src gov-src-${esc(p.source)}">${esc(p.source)}</span>
        <span class="gov-status">${esc(p.status)}</span><span class="gov-muted">${esc(p.id)} · v${p.version} · plan v${p.planVersion}</span></div>
      <div class="gov-card-title">${esc(p.summary)}</div>
      ${proposalBody(p)}
      ${p.validation && !p.validation.valid ? `<div class="gov-error">Rule engine blocked: ${p.validation.errors.map(esc).join('; ')}</div>` : ''}
      <div class="gov-kv"><b>Required approvals</b> ${p.requiredApprovers.map(r => `${p.approvals.some(a => a.requirement === r.label) ? '✅' : '⏳'} ${esc(r.label)}`).join(' · ')}</div>
      ${['AWAITING_APPROVAL', 'ESCALATED'].includes(p.status) ? (canActOn(p, actorId)
        ? `<div class="gov-actions"><button class="gov-btn gov-approve" data-gov-approve="${esc(p.id)}" data-v="${p.version}">Approve as ${esc(name(actorId))}</button><button class="gov-btn gov-reject" data-gov-reject="${esc(p.id)}" data-v="${p.version}">Reject</button></div>`
        : `<div class="gov-muted">${esc(name(actorId))} holds no outstanding decision right here — switch persona to the listed approver.</div>`) : ''}
    </div>`;
  return `<h4>Open decisions (${open.length})</h4>${open.map(card).join('') || '<p class="gov-muted">No pending approvals.</p>'}
    <h4>Recent decisions</h4>${closed.map(card).join('') || '<p class="gov-muted">None yet.</p>'}`;
}

function renderWorkflows(s, actorId) {
  const d = s.derived;
  const me = s.travellers.find(t => t.id === actorId);
  const myShare = d.shares[actorId];
  const pay = d.paymentStatus;
  const scoring = (s.scoring || []).map(x => `<tr><td>${esc(x.name)}</td><td>${x.hardFeasible ? '✅' : '❌ ' + esc(x.infeasibleReason || '')}</td><td>${(x.score * 100).toFixed(1)}</td><td>${Object.entries(x.factors || {}).map(([k, f]) => `${esc(k)} ${f.value == null ? 'n/a' : f.value.toFixed(2)}${f.synthetic ? '*' : ''}`).join(' · ')}</td></tr>`).join('');
  const bookingRow = (type) => { const b = s.bookings[type]; return `<tr><td>${type}</td><td>${esc(b.status)}${b.ref ? ' · ' + esc(b.ref) : ''}</td><td>${b.status === 'pending' ? `<button class="gov-mini" data-gov-cmd="EXECUTE_BOOKING" data-type="${type}">Execute (Booking Agent)</button>` : ''}</td></tr>`; };
  return `
    <div class="gov-grid">
      <section class="gov-panel"><h4>1 · Preferences & consensus</h4>
        <button class="gov-btn" data-gov-cmd="RUN_PREFERENCE_ANALYSIS">Preference Agent: analyse my inputs</button>
        <button class="gov-btn" data-gov-cmd="RUN_CONSENSUS">Consensus Agent: score destinations</button>
        <button class="gov-btn" data-gov-cmd="CLOSE_VOTE">Close vote (admin)</button>
        <div class="gov-row">Vote: ${catalog.destinations.map(x => `<button class="gov-mini ${s.votes[actorId] === x.id ? 'gov-on' : ''}" data-gov-cmd="CAST_VOTE" data-destination="${esc(x.id)}">${esc(x.name)}</button>`).join(' ')}</div>
        ${scoring ? `<table class="gov-table"><tr><th>Destination</th><th>Hard feasible</th><th>Score</th><th>Normalised factors (* = synthetic)</th></tr>${scoring}</table>` : ''}
        ${s.plan.destinationId ? `<div class="gov-kv"><b>Selected destination</b> ${esc(s.plan.destinationId)}</div>` : ''}
        <div class="gov-row">Hard cap for active persona: <button class="gov-mini" data-gov-cmd="SET_SPENDING_CAP" data-cap="24000">Set my cap ₹24,000</button><button class="gov-mini" data-gov-cmd="SET_SPENDING_CAP" data-cap="30000">Set my cap ₹30,000</button></div>
      </section>
      <section class="gov-panel"><h4>2 · Scheduler Agent (date synthesis)</h4>
        <p class="gov-muted">Live LLM proposes → rule engine validates dates, flight IDs, hard constraints → Trip Admin approves.</p>
        <button class="gov-btn gov-primary" data-gov-cmd="SYNTHESIZE_DATES">Synthesize group dates</button>
        <div class="gov-kv"><b>Approved dates</b> ${s.plan.startDate ? `${esc(s.plan.startDate)} → ${esc(s.plan.endDate)}` : 'not yet approved'}</div>
        <div class="gov-row">Availability ${me ? 'for ' + esc(me.name) : ''}: ${catalog.calendarDates.slice(0, 10).map(dt => `<button class="gov-mini ${me?.availableDates?.includes(dt) ? 'gov-on' : ''}" data-gov-avail="${dt}">${dt.slice(5)}</button>`).join('')}</div>
      </section>
      <section class="gov-panel"><h4>3 · Payment Agent (budget escalation)</h4>
        <p class="gov-muted">Demo: switch to Aditi, accept invitation, then add activities. The rule engine detects the cap breach; the LLM only drafts the message.</p>
        <button class="gov-mini" data-gov-cmd="RESPOND_INVITATION" data-accept="1">Accept invitation (self)</button>
        <button class="gov-mini" data-gov-cmd="TOGGLE_ACTIVITY" data-activity="act-203">Toggle act-203</button>
        <button class="gov-mini" data-gov-cmd="TOGGLE_ACTIVITY" data-activity="act-304">Toggle act-304</button>
        <table class="gov-table"><tr><th>Traveller</th><th>Cap</th><th>Share</th><th>Consent</th></tr>
          ${s.travellers.filter(t => t.invitation === 'accepted').map(t => `<tr><td>${esc(t.name)}</td><td>${inr(t.spendingCapPaise)}</td><td>${inr(d.shares[t.id]?.totalPaise)}</td><td>${pay[t.id]?.approved ? '✅ signed' : pay[t.id]?.stale ? '⚠️ stale' : '⏳'}</td></tr>`).join('')}</table>
        ${myShare ? `<button class="gov-btn gov-primary" data-gov-cmd="APPROVE_PAYMENT_SHARE">Approve my share ${inr(myShare.totalPaise)} (plan v${s.planVersion})</button>` : '<p class="gov-muted">Active persona has no share.</p>'}
      </section>
      <section class="gov-panel"><h4>4 · Booking Agent (dependency-ordered)</h4>
        <table class="gov-table"><tr><th>Booking</th><th>Status</th><th></th></tr>${['flight', 'hotel', 'cab', 'activities'].map(bookingRow).join('')}</table>
        <p class="gov-muted">Flight before hotel; hotel before cab/activities. Requires approved dates, every traveller's signed consent, no open escalations and no kill switch.</p>
      </section>
      <section class="gov-panel"><h4>5 · Support Agent (exceptions)</h4>
        ${catalog.disruptions.map(x => `<button class="gov-mini" data-gov-cmd="TRIGGER_DISRUPTION" data-scenario="${esc(x.id)}">Trigger: ${esc(x.title)}</button>`).join(' ')}
        <div class="gov-row"><button class="gov-mini" data-gov-cmd="REQUEST_REFUND" data-amount="3000">Refund ₹3,000</button><button class="gov-mini" data-gov-cmd="REQUEST_REFUND" data-amount="8000">Refund ₹8,000 (needs Ops)</button></div>
      </section>
      <section class="gov-panel"><h4>Demo controls</h4>
        <button class="gov-mini" data-gov-cmd="ADVANCE_DEMO_CLOCK" data-hours="24">Advance clock 24h (admin)</button>
        <button class="gov-mini" data-gov-cmd="ADVANCE_DEMO_CLOCK" data-hours="72">Advance clock 72h (admin)</button>
        <button class="gov-mini gov-reject" data-gov-cmd="RESET_DEMO">Reset demo (admin)</button>
      </section>
    </div>`;
}

function renderTrace(s) {
  const agents = ['all', ...new Set(s.trace.map(t => t.agent))];
  const rows = filterTrace(s.trace, ui.traceFilter, ui.traceAgent).slice().reverse().slice(0, 150);
  return `<div class="gov-row">${TRACE_FILTERS.map(([k, l]) => `<button class="gov-mini ${ui.traceFilter === k ? 'gov-on' : ''}" data-gov-tfilter="${k}">${l}</button>`).join('')}
      <select id="gov-trace-agent">${agents.map(a => `<option ${a === ui.traceAgent ? 'selected' : ''} value="${esc(a)}">${a === 'all' ? 'Every agent' : esc(a)}</option>`).join('')}</select></div>
    <p class="gov-muted">Structured summaries only — no hidden chain-of-thought is stored or shown.</p>
    <div class="gov-table-wrap"><table class="gov-table gov-trace"><tr><th>Time</th><th>Agent</th><th>Task</th><th>Input</th><th>Output</th><th>Decision</th><th>Source</th><th>Policy</th><th>Approval</th><th>Approver</th><th>Status</th><th>IDs</th></tr>
    ${rows.map(t => `<tr><td>${esc(t.ts.slice(11, 19))}</td><td>${esc(t.agent)}</td><td>${esc(t.task)}</td><td>${esc(t.inputSummary)}</td><td>${esc(t.outputSummary)}</td><td>${esc(t.decision)}</td>
      <td><span class="gov-src gov-src-${esc(t.source)}">${esc(t.source)}</span>${t.provider ? `<br><small>${esc(t.provider)}</small>` : ''}</td><td>${esc(t.policyResult)}</td><td>${esc(t.approvalRequired)}</td><td>${esc(t.approver ? name(t.approver) : '—')}</td><td>${esc(t.status)}</td><td><small>${esc(t.id)}<br>${esc(t.correlationId || '')}</small></td></tr>`).join('')}</table></div>`;
}

function renderMonitoring(s) {
  return `<div class="gov-metrics">${s.derived.monitoring.map(m => `<div class="gov-metric gov-m-${esc(m.status.replace(/\s/g, '-'))}">
    <div class="gov-metric-name">${esc(m.name)}</div><div class="gov-metric-val">${m.value == null ? '—' : (m.value * 100).toFixed(1) + '%'}</div>
    <div class="gov-metric-status">${esc(m.status)}</div><small>${m.numerator}/${m.denominator} · threshold ${(m.threshold * 100).toFixed(0)}%<br>${esc(m.definition)}</small></div>`).join('')}</div>
    <div class="gov-kv"><b>LLM requests</b> ${s.counters.llmRequests} · <b>LLM failures</b> ${s.counters.llmFailures} · <b>Plan version</b> ${s.planVersion} · <b>Group budget</b> ${s.derived.groupBudget?.ok === false ? '⚠️ over' : 'within limit'}</div>`;
}

function renderAudit(s) {
  return `<p class="gov-muted">Append-only, hash-chained (${s.audit.length} entries). Each entry stores the previous entry's hash.</p>
    <div class="gov-table-wrap"><table class="gov-table"><tr><th>#</th><th>Time</th><th>Event</th><th>Actor</th><th>Outcome</th><th>Details</th><th>Hash</th></tr>
    ${s.audit.slice().reverse().slice(0, 200).map(a => `<tr class="${a.outcome !== 'ok' ? 'gov-row-bad' : ''}"><td>${a.seq}</td><td>${esc(a.ts.slice(11, 19))}</td><td>${esc(a.type)}</td><td>${esc(name(a.actorId))}</td><td>${esc(a.outcome)}</td><td><small>${esc(JSON.stringify(a.details)).slice(0, 220)}</small></td><td><small>${esc(a.hash)}</small></td></tr>`).join('')}</table></div>`;
}

function renderAgents(s) {
  return `<div class="gov-grid">${(s.agents || []).map((a) => `<section class="gov-panel"><h4>${esc(a.name)} <span class="gov-src gov-src-${a.kind === 'deterministic' ? 'deterministic-rule' : 'live-llm'}">${a.kind === 'deterministic' ? 'deterministic' : a.kind === 'hybrid' ? 'rules + LLM messaging' : 'LLM-enabled'}</span></h4>
    ${['responsibilities', 'inputs', 'outputs', 'tools', 'decisionRights', 'escalation', 'sharedState'].filter(f => a[f]).map(f => `<div class="gov-kv"><b>${f}</b> ${esc(Array.isArray(a[f]) ? a[f].join(', ') : a[f])}</div>`).join('')}</section>`).join('')}</div>`;
}

export function renderGovernanceConsole() {
  const root = document.getElementById('gto-governance-console-root');
  if (!root) return;
  const s = governance.state;
  if (!ui.open || !s) { root.innerHTML = ''; return; }
  const actorId = governance.actorProvider();
  const last = governance.lastResult;
  const body = { approvals: renderApprovals, workflows: renderWorkflows, trace: renderTrace, monitoring: renderMonitoring, audit: renderAudit, agents: renderAgents }[ui.tab](s, actorId);
  root.innerHTML = `<div class="gov-overlay" data-gov-close="1"></div><aside class="gov-drawer" role="dialog" aria-label="Governance Console">
    <header class="gov-drawer-head"><div><h3>🛡️ Governance Console</h3><small>Acting as <b>${esc(name(actorId))}</b> · ${governance.isLive ? (governance.liveLlm ? 'Live backend + live LLM' : 'Live backend, LLM disabled (fallback)') : 'Simulation Mode (browser-local engine)'}${governance.busy ? ' · working…' : ''}</small></div>
      <button class="gov-close" data-gov-close="1" aria-label="Close">✕</button></header>
    ${last ? `<div class="gov-result ${last.ok ? 'gov-ok' : 'gov-bad'}">${esc(last.type)} by ${esc(name(last.actor))}: ${last.ok ? 'OK' : 'DENIED — ' + esc(last.error || last.reason)}</div>` : ''}
    <nav class="gov-tabs">${TABS.map(([k, l]) => `<button class="gov-tab ${ui.tab === k ? 'gov-on' : ''}" data-gov-tab="${k}">${l}${k === 'approvals' ? ` (${governance.openProposals().length})` : ''}</button>`).join('')}</nav>
    <div class="gov-body">${body}</div></aside>`;
  bind(root, s, actorId);
}

function bind(root, s, actorId) {
  root.querySelectorAll('[data-gov-close]').forEach(el => el.addEventListener('click', closeGovernanceConsole));
  root.querySelectorAll('[data-gov-tab]').forEach(el => el.addEventListener('click', () => { ui.tab = el.dataset.govTab; renderGovernanceConsole(); }));
  root.querySelectorAll('[data-gov-tfilter]').forEach(el => el.addEventListener('click', () => { ui.traceFilter = el.dataset.govTfilter; renderGovernanceConsole(); }));
  root.querySelector('#gov-trace-agent')?.addEventListener('change', (e) => { ui.traceAgent = e.target.value; renderGovernanceConsole(); });
  root.querySelectorAll('[data-gov-approve]').forEach(el => el.addEventListener('click', () => governance.command('APPROVE', { proposalId: el.dataset.govApprove, version: Number(el.dataset.v) })));
  root.querySelectorAll('[data-gov-reject]').forEach(el => el.addEventListener('click', () => governance.command('REJECT', { proposalId: el.dataset.govReject, version: Number(el.dataset.v), comment: 'Rejected in Governance Console' })));
  root.querySelectorAll('[data-gov-alt]').forEach(el => el.addEventListener('click', async () => {
    const p = s.proposals[el.dataset.govProp];
    const r = await governance.command('REJECT', { proposalId: p.id, version: p.version, comment: `Chose alternative ${el.dataset.govAlt}` });
    if (r.ok && el.dataset.govAlt !== 'skip') await governance.command('TOGGLE_ACTIVITY', { activityId: el.dataset.govAlt });
  }));
  root.querySelectorAll('[data-gov-avail]').forEach(el => el.addEventListener('click', () => {
    const me = s.travellers.find(t => t.id === actorId); if (!me) return;
    const set = new Set(me.availableDates || []); set.has(el.dataset.govAvail) ? set.delete(el.dataset.govAvail) : set.add(el.dataset.govAvail);
    governance.command('SET_AVAILABILITY', { dates: [...set].sort() });
  }));
  root.querySelectorAll('[data-gov-cmd]').forEach(el => el.addEventListener('click', () => {
    const t = el.dataset.govCmd, ds = el.dataset;
    const payload = {
      CAST_VOTE: { destinationId: ds.destination }, RESPOND_INVITATION: { accept: true }, TOGGLE_ACTIVITY: { activityId: ds.activity },
      EXECUTE_BOOKING: { type: ds.type }, TRIGGER_DISRUPTION: { scenarioId: ds.scenario }, REQUEST_REFUND: { amountInr: Number(ds.amount), reason: 'Demo refund request' },
      ADVANCE_DEMO_CLOCK: { hours: Number(ds.hours) }, SET_SPENDING_CAP: { capInr: Number(ds.cap) },
      APPROVE_PAYMENT_SHARE: { planVersion: s.planVersion, amountInr: (s.derived.shares[actorId]?.totalPaise || 0) / 100 }
    }[t] || {};
    if (t === 'RESET_DEMO' && !confirm('Reset the synthetic demo state?')) return;
    governance.command(t, payload);
  }));
}
