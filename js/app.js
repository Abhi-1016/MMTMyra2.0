// js/app.js - Main Application Entry Point for Group Trip Orchestrator

import { tripState } from './trip-state.js';
import { renderHomeView } from './views/home-view.js';
import { renderFullscreenChat } from './views/fullscreen-chat.js';
import { renderSpecModal } from './views/spec-modal.js';
import { governance } from './agentic/client.js';
import { renderGovernanceConsole, openGovernanceConsole, formatCountdown } from './views/governance-console.js';

class GroupTripOrchestratorApp {
  constructor() {
    this.viewRoot = document.getElementById('gto-view-root');
    this.chatRoot = document.getElementById('gto-fullscreen-chat-root');
    this.specRoot = document.getElementById('gto-spec-modal-container');

    this.deviceWrapper = document.getElementById('device-wrapper');
    this.deviceToggleBtn = document.getElementById('btn-device-toggle');
    this.deviceModeIcon = document.getElementById('device-mode-icon');
    this.deviceModeText = document.getElementById('device-mode-text');

    this.personaSelect = document.getElementById('header-persona-select');
    this.personaAvatar = document.getElementById('header-persona-avatar');
    this.brandLogo = document.getElementById('btn-brand-logo');
    this.groupTripsNav = document.getElementById('nav-item-grouptrips');
    this.specModalBtn = document.getElementById('btn-open-spec-modal');
    this.modeIndicator = document.getElementById('gto-mode-indicator');

    this.init();
  }

  init() {
    this.setupGlobalEvents();
    this.subscribeToStore();
    this.render();
    this.initGovernance();
  }

  async initGovernance() {
    governance.setActorProvider(() => tripState.state.activePersonaId);
    tripState.attachGovernance(governance);
    governance.subscribe(() => { this.renderGovernanceBar(); renderGovernanceConsole(); });
    document.getElementById('gov-console-btn')?.addEventListener('click', () => openGovernanceConsole());
    document.getElementById('gov-kill-btn')?.addEventListener('click', () => {
      const govActive = governance.state?.killSwitch?.active;
      const storeActive = tripState.state.governance?.killSwitchActive;
      const next = !(govActive || storeActive);
      const reason = !next ? 'Resumed by authorised human' : (typeof prompt === 'function' ? (prompt('Reason for pausing autonomous execution?', 'Manual safety pause') || 'Manual safety pause') : 'Manual safety pause');
      if (typeof tripState.toggleKillSwitch === 'function') {
        tripState.toggleKillSwitch(next, reason);
      }
      governance.command('SET_KILL_SWITCH', { active: next, reason });
    });
    await governance.init();
    this.renderGovernanceBar();
    setInterval(() => this.renderGovernanceBar(), 1000);
  }

  renderGovernanceBar() {
    const s = governance.state;
    const mode = this.modeIndicator || document.getElementById('gto-mode-indicator');
    const lock = document.getElementById('gov-lock-pill');
    const kill = document.getElementById('gov-kill-btn');
    const plan = document.getElementById('gov-plan-pill');
    const count = document.getElementById('gov-pending-count');
    const bar = document.getElementById('gto-governance-bar');

    const orch = tripState.orchestrator;
    const ks = Boolean(s?.killSwitch?.active || tripState.state.governance?.killSwitchActive);
    const isLiveLlm = Boolean((governance.isLive && governance.liveLlm) || (orch?.backendAvailable && orch?.liveLlmAvailable));
    const providerName = governance.health?.provider || orch?.llmProvider || 'gemini';
    const modelName = governance.health?.model || orch?.llmModel || 'configured';

    if (mode) {
      if (ks) {
        mode.textContent = 'SYSTEM PAUSED — Autonomous Execution Blocked (Kill Switch Active)';
        mode.className = 'gov-mode-pill gov-mode-sim';
        mode.style.background = '#7f1d1d';
        mode.style.color = '#fecaca';
        mode.style.borderColor = '#ef4444';
      } else if (isLiveLlm) {
        mode.textContent = `Live LLM Mode (${providerName} / ${modelName})`;
        mode.className = 'gov-mode-pill gov-mode-live';
        mode.style.background = '';
        mode.style.color = '';
        mode.style.borderColor = '';
      } else {
        mode.textContent = 'Simulation Mode — Live LLM inference unavailable';
        mode.className = 'gov-mode-pill gov-mode-sim';
        mode.style.background = '';
        mode.style.color = '';
        mode.style.borderColor = '';
      }
    }

    if (!s || !lock || !kill || !plan || !count || !bar) return;

    const l = s.derived.lock;
    const remaining = l.locked ? 0 : Math.max(0, l.deadline - (l.now + (Date.now() - (s.__fetchedAt || (s.__fetchedAt = Date.now())))));
    lock.textContent = remaining > 0 ? `⏳ Planning window: ${formatCountdown(remaining)}` : '🔒 Plan locked — governed amendments only';
    lock.classList.toggle('gov-locked', remaining <= 0);
    plan.textContent = `Plan v${s.planVersion}`;
    kill.textContent = ks ? '▶ Resume Autonomous Execution' : '⏸ Pause Autonomous Execution';
    kill.classList.toggle('gov-paused', ks);
    bar.classList.toggle('gov-bar-paused', ks);
    bar.dataset.paused = ks ? 'Autonomous execution paused — read-only monitoring' : '';
    const n = governance.openProposals().length;
    count.textContent = n ? String(n) : '';
  }

  setupGlobalEvents() {
    this.brandLogo?.addEventListener('click', () => {
      tripState.closeFullChat();
    });

    this.groupTripsNav?.addEventListener('click', () => {
      tripState.closeFullChat();
    });

    this.personaSelect?.addEventListener('change', (e) => {
      tripState.setPersona(e.target.value);
    });

    this.deviceToggleBtn?.addEventListener('click', () => {
      const currentMode = tripState.state.deviceMode;
      const nextMode = currentMode === 'desktop' ? 'mobile' : 'desktop';
      tripState.setDeviceMode(nextMode);
    });

    this.specModalBtn?.addEventListener('click', () => {
      tripState.toggleSpecModal();
    });
  }

  subscribeToStore() {
    tripState.subscribe(() => {
      this.render();
    });
  }

  syncPersonaDropdown() {
    if (!this.personaSelect) return;
    const members = tripState.state.members || [];
    const currentVal = tripState.state.activePersonaId;
    const memberOptions = members.map(m =>
      `<option value="${m.id}">${m.name.split(' ')[0]} (${m.role === 'Trip Admin' ? 'Admin' : m.diet === 'Strict Vegetarian' ? 'Member • Veg' : 'Member'})</option>`
    );
    if (!members.some(m => m.id === 'user-ops')) {
      memberOptions.push('<option value="user-ops">Operations Desk</option>');
    }
    const optionsHtml = memberOptions.join('');
    if (this.personaSelect.innerHTML.trim() !== optionsHtml.trim()) {
      this.personaSelect.innerHTML = optionsHtml;
    }
    this.personaSelect.value = currentVal;
  }

  render() {
    const { isFullChatOpen, deviceMode } = tripState.state;
    const persona = tripState.getActivePersona();

    if (this.personaAvatar) this.personaAvatar.src = persona.avatar;
    this.syncPersonaDropdown();

    if (deviceMode === 'mobile') {
      this.deviceWrapper.classList.add('is-mobile-app');
      this.deviceModeIcon.textContent = '🖥️';
      this.deviceModeText.textContent = 'Desktop View';
    } else {
      this.deviceWrapper.classList.remove('is-mobile-app');
      this.deviceModeIcon.textContent = '📱';
      this.deviceModeText.textContent = 'Mobile App View';
    }

    this.viewRoot.innerHTML = '';
    renderHomeView(this.viewRoot);

    this.chatRoot.innerHTML = '';
    if (isFullChatOpen) {
      renderFullscreenChat(this.chatRoot);
    }

    this.specRoot.innerHTML = '';
    renderSpecModal(this.specRoot);

    renderGovernanceConsole();
    this.renderGovernanceBar();
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new GroupTripOrchestratorApp();
});
