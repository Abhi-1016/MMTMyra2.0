// js/components/booking-console.js - Permissioned Booking Console, Kill Switch & Monitoring

import { appState } from '../state.js';
import { tripState } from '../trip-state.js';

export function renderBookingConsole(container) {
  const pipeline = appState.state.bookingPipeline;
  const members = appState.state.members;
  const isPaused = appState.state.isBookingPaused;
  const pauseDetails = appState.state.pauseExceptionDetails;
  const killSwitchActive = tripState.state.governance?.killSwitchActive;
  const monitoring = tripState.getMonitoringMetrics();

  const totalTripCost = pipeline.reduce((sum, item) => sum + item.amount, 0);
  const perPersonCost = Math.round(totalTripCost / members.length);

  container.innerHTML = `
    <div class="booking-workspace-panel">
      <div class="booking-header">
        <div>
          <div class="section-kicker">Booking & Payment Agents • Governed Simulated Execution</div>
          <h2 class="panel-heading">Permissioned Booking Console</h2>
          <p class="panel-subtext">
            Booking Agent executes pre-approved simulated bookings in dependency priority order (Flights before Hotels). Funds are tracked via Group Wallet mandates.
          </p>
        </div>

        <div style="display: flex; gap: 10px; align-items: center; flex-wrap: wrap;">
          <button class="btn btn-sm" id="btn-console-kill-switch" style="background: ${killSwitchActive ? '#15803d' : '#dc2626'}; color: #fff; font-weight: 800; padding: 8px 14px; border-radius: 6px; border: none; cursor: pointer;">
            ${killSwitchActive ? '▶ Resume Autonomous Execution' : '🛑 Pause Autonomous Execution'}
          </button>
          <div class="booking-summary-pill">
            <div class="pill-label">Total Simulated Group Booking</div>
            <div class="pill-amount">₹${totalTripCost.toLocaleString()} <span class="per-person">(₹${perPersonCost.toLocaleString()}/person)</span></div>
          </div>
        </div>
      </div>

      ${killSwitchActive ? `
        <div class="exception-alert-banner" style="background: #fef2f2; border: 2px solid #dc2626; margin-bottom: 16px;">
          <div class="exception-header">
            <span class="exception-icon">🛑</span>
            <div class="exception-title-group">
              <h3>SYSTEM PAUSED — Emergency Kill Switch Active</h3>
              <span class="exception-level">Autonomous bookings, payment commitments, and itinerary edits are blocked. Audit logs remain read-only accessible.</span>
            </div>
          </div>
        </div>
      ` : ''}

      <div class="permission-scope-card">
        <div class="scope-icon-wrap">🛡️</div>
        <div class="scope-text-wrap">
          <div class="scope-title-row">
            <h4>Human-in-the-Loop Booking Permission Scope</h4>
            <span class="scope-badge">Level 3: Scoped Execution</span>
          </div>
          <div class="scope-rules-grid">
            <div class="scope-rule"><strong>Approved Scope:</strong> Flights + Curated Stays (strict flight-first Rule 5 dependency)</div>
            <div class="scope-rule"><strong>Individual Spending Caps:</strong> Independently enforced per traveller (Rule 3)</div>
            <div class="scope-rule"><strong>Price Tolerance Cap:</strong> ₹1,500 max auto-variation allowance</div>
            <div class="scope-rule"><strong>Pause Trigger:</strong> Price spike &gt; ₹1,500 or refund &gt; ₹5,000 escalates to human approval</div>
          </div>
        </div>
        <button class="btn btn-sm btn-ghost" id="btn-trigger-pause-demo">
          ⚡ Simulate Price Spike Exception
        </button>
      </div>

      ${isPaused && pauseDetails ? `
        <div class="exception-alert-banner">
          <div class="exception-header">
            <span class="exception-icon">🛑</span>
            <div class="exception-title-group">
              <h3>Booking Agent Paused: Human Checkpoint Needed</h3>
              <span class="exception-level">Escalated to Level 5: Human Confirmation Required</span>
            </div>
          </div>

          <div class="exception-body">
            <p><strong>Item Affected:</strong> ${pauseDetails.item}</p>
            <p class="exception-reason-text"><strong>Issue:</strong> ${pauseDetails.issue} (${pauseDetails.reason})</p>

            <div class="exception-actions">
              <button class="btn btn-sm btn-primary" id="btn-accept-spike">
                Accept Price Spike & Resume Booking
              </button>
              <button class="btn btn-sm btn-secondary" id="btn-alt-flight">
                Switch to Alternative Flight
              </button>
              <button class="btn btn-sm btn-ghost" id="btn-cancel-spike">
                Keep on Hold
              </button>
            </div>
          </div>
        </div>
      ` : ''}

      <div class="booking-columns-grid">
        <div class="pipeline-column">
          <div class="column-header-row">
            <h3>Scarcity Priority Execution Order</h3>
            <span class="dependency-hint">Rule 5: Flights booked first before accommodation</span>
          </div>

          <div class="pipeline-items-list">
            ${pipeline.map((item, idx) => `
              <div class="pipeline-item-card status-${item.status.toLowerCase().replace(/\s+/g, '-')}">
                <div class="pipeline-rank-badge">#${idx + 1} Priority</div>

                <div class="pipeline-item-main">
                  <div class="pipeline-item-top">
                    <h4 class="pipeline-item-title">${item.component}</h4>
                    <span class="pipeline-cost">₹${item.amount.toLocaleString()}</span>
                  </div>
                  <div class="pipeline-provider">${item.provider}</div>
                  <div class="pipeline-scarcity">
                    <span class="scarcity-indicator">⚡ ${item.scarcity}</span>
                  </div>

                  <div class="pipeline-progress-bar-wrap">
                    <div class="progress-track">
                      <div class="progress-fill" style="width: ${item.progress}%;"></div>
                    </div>
                    <div class="progress-text-row">
                      <span class="status-label">✓ ${item.status}</span>
                      <span class="capture-label">${item.captureStatus}</span>
                    </div>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="payment-safeguards-column">
          <div class="column-header-row">
            <h3>Group Wallet & Monitoring Telemetry</h3>
            <span class="mandate-badge">Simulated Payment Gateway</span>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 12px; font-size: 11px;">
            ${[
              { label: 'Audit Error Rate (>1% alert)', metric: monitoring.auditErrorRate },
              { label: 'Approval Rate (<80% alert)', metric: monitoring.approvalRate },
              { label: 'Invite Accept Rate (<40% alert)', metric: monitoring.invitationAcceptanceRate },
              { label: 'Payment Failure Rate (>10% alert)', metric: monitoring.paymentFailureRate }
            ].map(item => `
              <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px;">
                <div style="color: #64748b; font-weight: 700;">${item.label}</div>
                <div style="font-size: 14px; font-weight: 900; color: #0f172a; margin-top: 2px;">${item.metric.display}</div>
                <div style="font-size: 10px; color: #475569;">${item.metric.status} (${item.metric.numerator}/${item.metric.denominator})</div>
              </div>
            `).join('')}
          </div>

          <div class="member-mandates-list">
            ${members.map(m => `
              <div class="member-mandate-card">
                <div class="mandate-member-top">
                  <div class="member-info-mini">
                    <img src="${m.avatar}" alt="${m.name}" class="member-mandate-avatar" />
                    <div>
                      <div class="member-mandate-name">${m.name}</div>
                      <div class="member-mandate-role">${m.role}</div>
                    </div>
                  </div>
                  <span class="mandate-tag">Simulated Mandate</span>
                </div>

                <div class="mandate-stats-grid">
                  <div class="mandate-stat">
                    <span class="stat-lbl">Authorized:</span>
                    <span class="stat-val">₹${m.authAmount.toLocaleString()}</span>
                  </div>
                  <div class="mandate-stat">
                    <span class="stat-lbl">Captured:</span>
                    <span class="stat-val text-green">₹${m.paidAmount.toLocaleString()}</span>
                  </div>
                  <div class="mandate-stat">
                    <span class="stat-lbl">Uncaptured:</span>
                    <span class="stat-val text-muted">₹${(m.authAmount - m.paidAmount).toLocaleString()}</span>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#btn-console-kill-switch')?.addEventListener('click', () => {
    tripState.toggleKillSwitch(!killSwitchActive);
    renderBookingConsole(container);
  });

  container.querySelector('#btn-trigger-pause-demo')?.addEventListener('click', () => {
    appState.triggerBookingPauseSimulation();
  });

  container.querySelector('#btn-accept-spike')?.addEventListener('click', () => {
    appState.resumeBookingWithResolution('Accepted Spike');
  });

  container.querySelector('#btn-alt-flight')?.addEventListener('click', () => {
    appState.resumeBookingWithResolution('Switched to Alternative');
  });

  container.querySelector('#btn-cancel-spike')?.addEventListener('click', () => {
    appState.resumeBookingWithResolution('Cancelled Spike');
  });
}
