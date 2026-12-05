// js/app.js - Main Application Entry Point for Group Trip Orchestrator

import { mmtState } from './mmt-state.js';
import { renderHomeView } from './views/home-view.js';
import { renderFullscreenChat } from './views/fullscreen-chat.js';
import { renderSpecModal } from './views/spec-modal.js';

class GroupTripOrchestratorApp {
  constructor() {
    this.viewRoot = document.getElementById('mmt-view-root');
    this.chatRoot = document.getElementById('mmt-fullscreen-chat-root');
    this.specRoot = document.getElementById('mmt-spec-modal-container');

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
  }

  setupGlobalEvents() {
    this.brandLogo?.addEventListener('click', () => {
      mmtState.closeFullChat();
    });

    this.groupTripsNav?.addEventListener('click', () => {
      mmtState.closeFullChat();
    });

    this.personaSelect?.addEventListener('change', (e) => {
      mmtState.setPersona(e.target.value);
    });

    this.deviceToggleBtn?.addEventListener('click', () => {
      const currentMode = mmtState.state.deviceMode;
      const nextMode = currentMode === 'desktop' ? 'mobile' : 'desktop';
      mmtState.setDeviceMode(nextMode);
    });

    this.specModalBtn?.addEventListener('click', () => {
      mmtState.toggleSpecModal();
    });
  }

  subscribeToStore() {
    mmtState.subscribe(() => {
      this.render();
    });
  }

  syncPersonaDropdown() {
    if (!this.personaSelect) return;
    const members = mmtState.state.members || [];
    const currentVal = mmtState.state.activePersonaId;
    const optionsHtml = members.map(m => `<option value="${m.id}">${m.name.split(' ')[0]} (${m.role === 'Trip Admin' ? 'Admin' : m.diet === 'Strict Vegetarian' ? 'Member • Veg' : 'Member'})</option>`).join('');
    if (this.personaSelect.innerHTML.trim() !== optionsHtml.trim()) {
      this.personaSelect.innerHTML = optionsHtml;
    }
    this.personaSelect.value = currentVal;
  }

  syncTransparencyBanner() {
    if (!this.modeIndicator) return;
    const orch = mmtState.orchestrator;
    const killActive = mmtState.state.governance?.killSwitchActive;
    if (killActive) {
      this.modeIndicator.style.background = '#7f1d1d';
      this.modeIndicator.style.color = '#fecaca';
      this.modeIndicator.style.borderColor = '#ef4444';
      this.modeIndicator.textContent = 'SYSTEM PAUSED — Autonomous Execution Blocked (Kill Switch Active)';
      return;
    }
    if (orch?.backendAvailable && orch?.liveLlmAvailable) {
      this.modeIndicator.style.background = '#064e3b';
      this.modeIndicator.style.color = '#a7f3d0';
      this.modeIndicator.style.borderColor = '#10b981';
      this.modeIndicator.textContent = `Live LLM Mode (${orch.llmProvider || 'gemini'} / ${orch.llmModel || 'configured'})`;
    } else {
      this.modeIndicator.style.background = '#1e293b';
      this.modeIndicator.style.color = '#fbbf24';
      this.modeIndicator.style.borderColor = '#475569';
      this.modeIndicator.textContent = 'Simulation Mode — Live LLM inference unavailable';
    }
  }

  render() {
    const { isFullChatOpen, deviceMode } = mmtState.state;
    const persona = mmtState.getActivePersona();

    if (this.personaAvatar) this.personaAvatar.src = persona.avatar;
    this.syncPersonaDropdown();
    this.syncTransparencyBanner();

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
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new GroupTripOrchestratorApp();
});
