// js/app.js - Main Orchestrator for Group Trip Orchestrator Group Travel (Group Trip Orchestrator)

import { tripState } from './trip-state.js';
import { renderHomeView } from './views/home-view.js';
import { renderFullscreenChat } from './views/fullscreen-chat.js';
import { renderSpecModal } from './views/spec-modal.js';
import { governance } from './agentic/client.js';
import { renderGovernanceConsole, openGovernanceConsole, formatCountdown } from './views/governance-console.js';

class GTOApp {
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
      const active = governance.state?.killSwitch?.active;
      const reason = active ? 'Resumed by authorised human' : (prompt('Reason for pausing autonomous execution?', 'Manual safety pause') || 'Manual safety pause');
      governance.command('SET_KILL_SWITCH', { active: !active, reason });
    });
    await governance.init();
    setInterval(() => this.renderGovernanceBar(), 1000);
  }

  renderGovernanceBar() {
    const s = governance.state;
    const mode = document.getElementById('gov-mode-pill');
    const lock = document.getElementById('gov-lock-pill');
    const kill = document.getElementById('gov-kill-btn');
    const plan = document.getElementById('gov-plan-pill');
    const count = document.getElementById('gov-pending-count');
    const bar = document.getElementById('gto-governance-bar');
    if (!s || !mode) return;
    if (!governance.isLive || !governance.liveLlm) {
      mode.textContent = 'Simulation Mode — Live LLM inference unavailable.';
      mode.className = 'gov-mode-pill gov-mode-sim';
    } else {
      mode.textContent = `Live LLM · ${governance.health.model}`;
      mode.className = 'gov-mode-pill gov-mode-live';
    }
    const l = s.derived.lock;
    const remaining = l.locked ? 0 : Math.max(0, l.deadline - (l.now + (Date.now() - (s.__fetchedAt || (s.__fetchedAt = Date.now())))));
    lock.textContent = remaining > 0 ? `⏳ Planning window: ${formatCountdown(remaining)}` : '🔒 Plan locked — governed amendments only';
    lock.classList.toggle('gov-locked', remaining <= 0);
    plan.textContent = `Plan v${s.planVersion}`;
    const ks = s.killSwitch.active;
    kill.textContent = ks ? '▶ Resume Autonomous Execution' : '⏸ Pause Autonomous Execution';
    kill.classList.toggle('gov-paused', ks);
    bar.classList.toggle('gov-bar-paused', ks);
    bar.dataset.paused = ks ? 'Autonomous execution paused — read-only monitoring' : '';
    const n = governance.openProposals().length;
    count.textContent = n ? String(n) : '';
  }

  setupGlobalEvents() {
    // Brand logo returns to Home
    this.brandLogo?.addEventListener('click', () => {
      tripState.closeFullChat();
    });

    // Requirement 1: Only Group Trips is clickable in service bar
    this.groupTripsNav?.addEventListener('click', () => {
      tripState.closeFullChat();
    });

    // Persona switch
    this.personaSelect?.addEventListener('change', (e) => {
      tripState.setPersona(e.target.value);
    });

    // Device mode toggle (Desktop Web vs Native Mobile App)
    this.deviceToggleBtn?.addEventListener('click', () => {
      const currentMode = tripState.state.deviceMode;
      const nextMode = currentMode === 'desktop' ? 'mobile' : 'desktop';
      tripState.setDeviceMode(nextMode);
    });

    // Spec modal trigger
    this.specModalBtn?.addEventListener('click', () => {
      tripState.toggleSpecModal();
    });
  }

  subscribeToStore() {
    tripState.subscribe(() => {
      this.render();
    });
  }

  render() {
    const { isFullChatOpen, deviceMode } = tripState.state;
    const persona = tripState.getActivePersona();

    // 1. Sync Persona Header UI
    if (this.personaAvatar) this.personaAvatar.src = persona.avatar;
    if (this.personaSelect && this.personaSelect.value !== tripState.state.activePersonaId) {
      this.personaSelect.value = tripState.state.activePersonaId;
    }

    // 2. Sync Device Shell (Desktop vs Mobile App)
    if (deviceMode === 'mobile') {
      this.deviceWrapper.classList.add('is-mobile-app');
      this.deviceModeIcon.textContent = '🖥️';
      this.deviceModeText.textContent = 'Desktop View';
    } else {
      this.deviceWrapper.classList.remove('is-mobile-app');
      this.deviceModeIcon.textContent = '📱';
      this.deviceModeText.textContent = 'Mobile App View';
    }

    // 3. Render Main View (Search & Home)
    this.viewRoot.innerHTML = '';
    renderHomeView(this.viewRoot);

    // 4. Render Full-Screen Orchestrator Chat Workspace (Requirement 7)
    this.chatRoot.innerHTML = '';
    if (isFullChatOpen) {
      renderFullscreenChat(this.chatRoot);
    }

    // 5. Render Spec Modal
    this.specRoot.innerHTML = '';
    renderSpecModal(this.specRoot);

    // 6. Governance console reflects the active persona
    renderGovernanceConsole();
    this.renderGovernanceBar();
  }
}

// Instantiate on DOM ready
document.addEventListener('DOMContentLoaded', () => {
  new GTOApp();
});
