// js/views/governance-panels.js - Agent Trace Panel, Governance Monitoring, Kill Switch, 72h Lock & Dynamic Scoring

import { SCORING_FACTORS } from '../data.js';
import { POLICY_CONFIG } from '../governance/policy-config.js';

export function renderAgentTraceAndGovernanceTab(tripState) {
  const st = tripState.state;
  const gov = st.governance || {};
  const lockStatus = tripState.getPlanLockStatus();
  const monitoring = tripState.getMonitoringMetrics();
  const traceFilter = st.traceFilter || 'all';
  const rawTrace = st.agentTrace || [];
  const auditEntries = (st.auditLog || []).slice().reverse();
  const persona = tripState.getActivePersona();

  const filteredTrace = rawTrace.filter(evt => {
    if (traceFilter === 'all') return true;
    if (traceFilter === 'llm') return String(evt.executionSource).toLowerCase().includes('llm');
    if (traceFilter === 'rules') return String(evt.executionSource).toLowerCase().includes('rule');
    if (traceFilter === 'approvals') return evt.status === 'Approved' || evt.status === 'Awaiting human approval';
    if (traceFilter === 'exceptions') return evt.status === 'Escalated' || evt.status === 'Validation failed' || evt.status === 'Rejected' || String(evt.policyValidationResult).includes('BLOCKED');
    if (traceFilter === 'executed') return evt.status === 'Executed';
    return true;
  }).slice().reverse();

  const statusColors = {
    Normal: { bg: '#dcfce7', text: '#166534', border: '#86efac' },
    Warning: { bg: '#fef9c3', text: '#854d0e', border: '#fde047' },
    Critical: { bg: '#fee2e2', text: '#991b1b', border: '#fca5a5' },
    'Insufficient data': { bg: '#f1f5f9', text: '#475569', border: '#cbd5e1' }
  };

  const metricCards = [
    { title: 'Audit Error Rate', rule: 'Alert > 1%', m: monitoring.auditErrorRate },
    { title: 'Approval Rate', rule: 'Alert < 80%', m: monitoring.approvalRate },
    { title: 'Invitation Acceptance', rule: 'Alert < 40%', m: monitoring.invitationAcceptanceRate },
    { title: 'Payment Failure Rate', rule: 'Alert > 10%', m: monitoring.paymentFailureRate }
  ];

  return `
    <div class="gto-governance-panel" style="padding: 20px; display: flex; flex-direction: column; gap: 18px;">

      <!-- 1. Emergency Kill Switch & 72-Hour Plan Lock Bar -->
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px;">
        <!-- Kill Switch Card -->
        <div style="background: ${gov.killSwitchActive ? '#fef2f2' : '#ffffff'}; border: 2px solid ${gov.killSwitchActive ? '#dc2626' : '#cbd5e1'}; border-radius: 12px; padding: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <strong style="font-size: 13.5px; color: #0f172a;">🛑 Emergency Kill Switch</strong>
            <span style="font-size: 11px; font-weight: 800; padding: 3px 8px; border-radius: 999px; background: ${gov.killSwitchActive ? '#dc2626' : '#16a34a'}; color: #fff;">
              ${gov.killSwitchActive ? 'SYSTEM PAUSED' : 'ACTIVE'}
            </span>
          </div>
          <p style="font-size: 11.5px; color: #475569; margin: 0 0 10px 0;">
            ${gov.killSwitchActive
              ? `Paused by ${gov.killSwitchUpdatedBy || 'Admin'}. Autonomous bookings, payment commitments, and itinerary edits are blocked in backend & state.`
              : 'Blocks all autonomous bookings, payment commitments, and automatic itinerary edits while keeping audit logs readable.'}
          </p>
          <button id="btn-gov-toggle-killswitch" style="width: 100%; padding: 8px 12px; font-size: 12px; font-weight: 800; border-radius: 6px; border: none; cursor: pointer; background: ${gov.killSwitchActive ? '#15803d' : '#dc2626'}; color: #fff;">
            ${gov.killSwitchActive ? '▶ Resume Autonomous Execution (Authorized Admin)' : '🛑 Pause Autonomous Execution'}
          </button>
        </div>

        <!-- 72-Hour Plan Lock Card -->
        <div style="background: ${lockStatus.locked ? '#fff7ed' : '#ffffff'}; border: 1.5px solid ${lockStatus.locked ? '#ea580c' : '#cbd5e1'}; border-radius: 12px; padding: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <strong style="font-size: 13.5px; color: #0f172a;">⏱️ 72-Hour Plan Lock</strong>
            <span style="font-size: 11px; font-weight: 800; padding: 3px 8px; border-radius: 999px; background: ${lockStatus.locked ? '#ea580c' : '#0284c7'}; color: #fff;">
              ${lockStatus.locked ? lockStatus.lockStatus : `${lockStatus.remainingHours}h Remaining`}
            </span>
          </div>
          <p style="font-size: 11.5px; color: #475569; margin: 0 0 10px 0;">
            Deadline: <strong>${new Date(lockStatus.deadlineTimestamp).toLocaleString()}</strong> • Proposal Version: <strong>v${gov.proposalVersion}</strong>.
            ${lockStatus.locked ? `Locked with ${lockStatus.unresolvedApprovals.length} unresolved approval(s).` : 'Persisted across refreshes.'}
          </p>
          <div style="display: flex; gap: 6px;">
            <button id="btn-gov-simulate-72h-expire" style="flex: 1; padding: 6px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; border: 1px solid #cbd5e1; background: #f8fafc; color: #334155; cursor: pointer;">
              Simulate 72h Expiry
            </button>
            <button id="btn-gov-reset-72h" style="flex: 1; padding: 6px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; border: 1px solid #cbd5e1; background: #f8fafc; color: #334155; cursor: pointer;">
              Reset 72h Window
            </button>
          </div>
        </div>
      </div>

      <!-- 2. Governance & Monitoring Panel (Section 12) -->
      <div style="background: #ffffff; border: 1.5px solid #e2e8f0; border-radius: 12px; padding: 16px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; flex-wrap: wrap; gap: 8px;">
          <div>
            <h3 style="font-size: 14.5px; font-weight: 800; color: #0a223d; margin: 0;">📊 Governance & Monitoring Thresholds</h3>
            <span style="font-size: 11px; color: #64748b;">Calculated dynamically from live event counters (N/A shown when denominator is zero).</span>
          </div>
          <span style="font-size: 11px; color: #475569; font-weight: 700;">Active Actor: ${persona.name} (${persona.role})</span>
        </div>

        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 10px;">
          ${metricCards.map(c => {
            const sc = statusColors[c.m.status] || statusColors['Insufficient data'];
            return `
              <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                  <span style="font-size: 11px; font-weight: 700; color: #334155;">${c.title}</span>
                  <span style="font-size: 9.5px; font-weight: 800; padding: 2px 6px; border-radius: 4px; background: ${sc.bg}; color: ${sc.text}; border: 1px solid ${sc.border};">${c.m.status}</span>
                </div>
                <div style="font-size: 18px; font-weight: 900; color: #0f172a; margin: 4px 0;">${c.m.display}</div>
                <div style="font-size: 10px; color: #64748b;">${c.rule} • Count: ${c.m.numerator}/${c.m.denominator}</div>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <!-- 3. Live Agent Activity Trace Panel (Section 8) -->
      <div style="background: #ffffff; border: 1.5px solid #e2e8f0; border-radius: 12px; padding: 16px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; flex-wrap: wrap; gap: 8px;">
          <div>
            <h3 style="font-size: 14.5px; font-weight: 800; color: #0a223d; margin: 0;">🛰️ Live Agent Activity Trace (${filteredTrace.length})</h3>
            <span style="font-size: 11px; color: #64748b;">Generated strictly from real application workflow events, LLM calls, rule checks & human approvals.</span>
          </div>
          <div style="display: flex; gap: 4px; flex-wrap: wrap;">
            ${[
              { key: 'all', label: 'All Agents' },
              { key: 'llm', label: 'LLM Actions' },
              { key: 'rules', label: 'Rule Engine' },
              { key: 'approvals', label: 'Human Approvals' },
              { key: 'exceptions', label: 'Exceptions' },
              { key: 'executed', label: 'Executed' }
            ].map(f => `
              <button class="btn-trace-filter" data-trace-filter="${f.key}" style="padding: 4px 9px; font-size: 10.5px; font-weight: 700; border-radius: 999px; border: 1px solid ${traceFilter === f.key ? '#0284c7' : '#cbd5e1'}; background: ${traceFilter === f.key ? '#0284c7' : '#f8fafc'}; color: ${traceFilter === f.key ? '#fff' : '#334155'}; cursor: pointer;">
                ${f.label}
              </button>
            `).join('')}
          </div>
        </div>

        <div style="display: flex; flex-direction: column; gap: 8px; max-height: 360px; overflow-y: auto;">
          ${filteredTrace.length === 0 ? `
            <div style="padding: 16px; text-align: center; color: #64748b; font-size: 12px;">No trace events match this filter yet.</div>
          ` : filteredTrace.map(evt => `
            <details style="background: #f8fafc; border: 1px solid #e2e8f0; border-left: 4px solid ${String(evt.executionSource).toLowerCase().includes('llm') ? '#8b5cf6' : String(evt.policyValidationResult).includes('BLOCKED') ? '#dc2626' : '#0284c7'}; border-radius: 8px; padding: 10px 12px;">
              <summary style="cursor: pointer; list-style: none; display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
                <div style="font-size: 12px; color: #0f172a;">
                  <strong>${evt.agentName}</strong> → ${evt.taskPerformed}
                </div>
                <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
                  <span style="font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 4px; background: #e0f2fe; color: #0369a1;">${evt.executionSource}</span>
                  <span style="font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 4px; background: ${String(evt.policyValidationResult).includes('BLOCKED') ? '#fee2e2' : '#dcfce7'}; color: ${String(evt.policyValidationResult).includes('BLOCKED') ? '#991b1b' : '#166534'};">${evt.policyValidationResult}</span>
                  <span style="font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 4px; background: #f1f5f9; color: #334155;">${evt.status}</span>
                </div>
              </summary>
              <div style="margin-top: 8px; padding-top: 8px; border-top: 1px dashed #cbd5e1; font-size: 11px; color: #334155; display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 6px;">
                <div><strong>Input:</strong> ${evt.inputSummary}</div>
                <div><strong>Output:</strong> ${evt.outputSummary}</div>
                <div><strong>Decision:</strong> ${evt.decision}</div>
                <div><strong>Human Gate:</strong> ${evt.humanApprovalRequirement}</div>
                <div><strong>Approver:</strong> ${evt.approverIdentity}</div>
                <div><strong>Correlation ID:</strong> <code>${evt.correlationId}</code></div>
                <div><strong>Timestamp:</strong> ${new Date(evt.timestamp).toLocaleTimeString()}</div>
              </div>
            </details>
          `).join('')}
        </div>
      </div>

      <!-- 4. Append-Only Audit Log (Section 9) -->
      <div style="background: #ffffff; border: 1.5px solid #e2e8f0; border-radius: 12px; padding: 16px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; flex-wrap: wrap; gap: 8px;">
          <h3 style="font-size: 14.5px; font-weight: 800; color: #0a223d; margin: 0;">📜 Append-Only Audit Trail (${auditEntries.length})</h3>
          <a href="/api/logs/export" target="_blank" rel="noopener" style="font-size: 11px; font-weight: 700; color: #0284c7; text-decoration: none; border: 1px solid #bae6fd; padding: 4px 10px; border-radius: 6px; background: #f0f9ff;">
            ⬇ Export Sanitized JSON Logs
          </a>
        </div>
        <div style="max-height: 220px; overflow-y: auto; border: 1px solid #e2e8f0; border-radius: 8px;">
          <table style="width: 100%; border-collapse: collapse; font-size: 11px;">
            <thead style="background: #f8fafc; position: sticky; top: 0;">
              <tr style="text-align: left; border-bottom: 1px solid #e2e8f0;">
                <th style="padding: 6px 10px;">Time</th>
                <th style="padding: 6px 10px;">Event</th>
                <th style="padding: 6px 10px;">Actor</th>
                <th style="padding: 6px 10px;">Summary</th>
                <th style="padding: 6px 10px;">Result</th>
              </tr>
            </thead>
            <tbody>
              ${auditEntries.length === 0 ? `
                <tr><td colspan="5" style="padding: 12px; text-align: center; color: #64748b;">Audit log initializes on first action.</td></tr>
              ` : auditEntries.slice(0, 40).map(a => `
                <tr style="border-bottom: 1px solid #f1f5f9;">
                  <td style="padding: 6px 10px; white-space: nowrap;">${new Date(a.timestamp).toLocaleTimeString()}</td>
                  <td style="padding: 6px 10px; font-weight: 700;">${a.eventType}</td>
                  <td style="padding: 6px 10px;">${a.actorId} (${a.actorRole})</td>
                  <td style="padding: 6px 10px;">${a.summary}</td>
                  <td style="padding: 6px 10px; font-weight: 800; color: ${a.result === 'BLOCKED' ? '#dc2626' : '#15803d'};">${a.result}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  `;
}

export function renderDynamicConsensusSection(tripState) {
  const weights = tripState.state.scoringWeights || POLICY_CONFIG.defaultScoringWeights;
  const ranked = tripState.getDynamicDestinationScores();

  return `
    <div style="background: #ffffff; border: 1.5px solid #e2e8f0; border-radius: 14px; padding: 18px; margin-bottom: 20px; box-shadow: 0 4px 14px rgba(0,0,0,0.03);">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; flex-wrap: wrap; gap: 8px;">
        <div>
          <h4 style="font-size: 15px; font-weight: 800; color: #0a223d; margin: 0;">📊 Consensus Agent — Dynamic Multi-Factor Destination Scoring</h4>
          <p style="font-size: 11.5px; color: #64748b; margin: 2px 0 0 0;">Computed dynamically from member budgets, dietary/mobility hard constraints, and calendar overlaps (Rule 1 gated).</p>
        </div>
        <button id="btn-reset-consensus-weights" style="font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 6px; border: 1px solid #cbd5e1; background: #f8fafc; cursor: pointer;">Reset Weights</button>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 14px;">
        ${SCORING_FACTORS.slice(0, 4).map(f => `
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px;">
            <div style="display: flex; justify-content: space-between; font-size: 11px; font-weight: 700;">
              <span>${f.name}</span>
              <span>${weights[f.id]}%</span>
            </div>
            <input type="range" min="0" max="50" step="5" value="${weights[f.id]}" class="gto-consensus-weight-slider" data-factor="${f.id}" style="width: 100%; margin-top: 4px;" />
          </div>
        `).join('')}
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px;">
        ${ranked.map((d, idx) => `
          <div style="background: ${d.feasible ? (idx === 0 ? '#f0fdf4' : '#f8fafc') : '#fef2f2'}; border: 1.5px solid ${d.feasible ? (idx === 0 ? '#86efac' : '#cbd5e1') : '#fca5a5'}; border-radius: 10px; padding: 12px;">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <span style="font-size: 10px; font-weight: 800; color: ${d.feasible ? '#15803d' : '#991b1b'};">
                ${d.feasible ? (idx === 0 ? '👑 #1 FEASIBLE' : `#${idx + 1} FEASIBLE`) : '⛔ HARD CONSTRAINT BLOCKED'}
              </span>
              <strong style="font-size: 16px; color: #0f172a;">${d.currentScore}/100</strong>
            </div>
            <div style="font-size: 13px; font-weight: 800; color: #0a223d; margin: 4px 0;">${d.name}</div>
            <div style="font-size: 10.5px; color: #475569; margin-bottom: 6px;">${d.estCost} • Pref ${d.rawScores.prefFit} • Budget ${d.rawScores.budgetFit} • Avail ${d.rawScores.availability}</div>
            <ul style="margin: 0; padding-left: 16px; font-size: 10.5px; color: #334155;">
              ${d.dynamicReasons.slice(0, 2).map(r => `<li>${r}</li>`).join('')}
            </ul>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}
