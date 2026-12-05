// js/views/spec-modal.js - 27-Stage Journey Spec, HITL Framework & Loopholes Modal

import { tripState } from '../trip-state.js';
import { JOURNEY_STAGES, PERMISSION_LEVELS } from '../data.js';
import { AGENT_SPECS } from '../agents/agent-specs.js';
import { POLICY_CONFIG } from '../governance/policy-config.js';

export function renderSpecModal(container) {
  const isOpen = tripState.state.isSpecModalOpen;

  if (!isOpen) {
    container.innerHTML = '';
    return;
  }

  container.innerHTML = `
    <div class="spec-modal-backdrop" id="spec-modal-backdrop">
      <div class="spec-modal-window">
        <div class="spec-modal-header">
          <div style="display: flex; align-items: center; gap: 10px;">
            <span style="font-size: 22px;">📋</span>
            <div>
              <h3 style="font-size: 16px; font-weight: 800; color: #fff;">
                Group Trip Orchestrator Customer Journey Specification
              </h3>
              <span style="font-size: 11px; color: #a4c2e6;">
                Architecture, 27 Journey Stages, Loopholes & HITL Principles
              </span>
            </div>
          </div>
          <button class="btn-close-drawer" id="btn-close-spec-modal" style="font-size: 26px;">&times;</button>
        </div>

        <div class="spec-modal-body">
          <!-- 7-Agent Architecture & Decision Rights -->
          <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; margin-bottom: 16px;">
            <h4 style="font-size: 14px; font-weight: 800; color: #0a223d; margin-bottom: 8px;">
              Seven-Agent Architecture & Decision Rights (LLM proposes • Rules verify • Humans approve • System executes)
            </h4>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; font-size: 11px; margin-bottom: 10px;">
              ${Object.values(AGENT_SPECS).map(a => `
                <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px;">
                  <div style="font-weight: 800; color: #0f172a;">${a.name}</div>
                  <div style="color: #0369a1; font-weight: 700; font-size: 10px;">${a.executionMode}</div>
                  <div style="color: #475569; margin-top: 3px;">${a.decisionRights}</div>
                </div>
              `).join('')}
            </div>
            <div style="font-size: 11px; color: #334155;">
              <strong>Decision Rights Matrix:</strong>
              ${POLICY_CONFIG.decisionRights.map(r => `<span style="display:inline-block; background:#e2e8f0; padding:2px 6px; border-radius:4px; margin:2px 4px 2px 0;"><strong>${r.decision}:</strong> ${r.agent} → <em>${r.humanAuthority}</em></span>`).join('')}
            </div>
          </div>

          <!-- 6-Level HITL Permission Framework (Section 6) -->
          <div style="background: #f0f7ff; border: 1px solid #c2e0ff; border-radius: 8px; padding: 14px; margin-bottom: 20px;">
            <h4 style="font-size: 14px; font-weight: 800; color: #003e6b; margin-bottom: 8px;">
              Section 6: Human-in-the-Loop Permission Framework
            </h4>
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; font-size: 11px;">
              ${PERMISSION_LEVELS.map(lvl => `
                <div style="background: #ffffff; border: 1px solid #d0e4ff; border-radius: 6px; padding: 8px;">
                  <div style="font-weight: 800; color: #005f9e;">${lvl.level}: ${lvl.name}</div>
                  <div style="color: #666; margin-top: 2px;">${lvl.controlRule}</div>
                </div>
              `).join('')}
            </div>
          </div>

          <!-- 27 Stages Table -->
          <h4 style="font-size: 14px; font-weight: 800; color: #0a223d; margin-bottom: 8px;">
            Complete 27-Stage Customer Journey Flow
          </h4>
          <div style="max-height: 380px; overflow-y: auto; border: 1px solid #e7e7e7; border-radius: 8px;">
            <table style="width: 100%; border-collapse: collapse; font-size: 12px;">
              <thead style="background: #fafafa; position: sticky; top: 0;">
                <tr style="border-bottom: 1px solid #ddd; text-align: left;">
                  <th style="padding: 8px 12px;">Stage #</th>
                  <th style="padding: 8px 12px;">Name</th>
                  <th style="padding: 8px 12px;">Actor</th>
                  <th style="padding: 8px 12px;">Loophole & Fix</th>
                  <th style="padding: 8px 12px;">Permission Level</th>
                </tr>
              </thead>
              <tbody>
                ${JOURNEY_STAGES.map(s => `
                  <tr style="border-bottom: 1px solid #eee;">
                    <td style="padding: 8px 12px; font-weight: 800; color: #eb2026;">${s.stage}</td>
                    <td style="padding: 8px 12px; font-weight: 700;">${s.name}</td>
                    <td style="padding: 8px 12px; color: #555;">${s.actor}</td>
                    <td style="padding: 8px 12px; color: #222;">${s.loopholeFix}</td>
                    <td style="padding: 8px 12px; font-weight: 700; color: #005f9e;">${s.permissionLevel}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;

  // Handlers
  container.querySelector('#btn-close-spec-modal')?.addEventListener('click', () => {
    tripState.toggleSpecModal();
  });

  container.querySelector('#spec-modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'spec-modal-backdrop') {
      tripState.toggleSpecModal();
    }
  });
}
