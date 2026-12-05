// js/agentic/client.js - Browser-side governance client.
// LIVE mode: when served by `node scratch/server.js`, every command goes to the authoritative backend (POST /api/command, /agent).
// SIMULATION mode: on static hosting (GitHub Pages) the same engine runs locally with deterministic, clearly labelled fallbacks.
import { GovernanceEngine } from './governance-engine.js';
import { Orchestrator, AGENT_SPECS } from './agents.js';
import { POLICY } from './policy.js';

const LS_KEY = 'gto-sim-governance-state-v1';

class GovernanceClient {
  constructor() {
    this.mode = 'initialising';
    this.health = null;
    this.state = null;
    this.listeners = new Set();
    this.actorProvider = () => 'user-1';
    this.lastResult = null;
    this.busy = false;
  }

  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { this.listeners.forEach(fn => { try { fn(this.state); } catch (e) { console.error(e); } }); }
  setActorProvider(fn) { this.actorProvider = fn; }
  get isLive() { return this.mode === 'live'; }
  get liveLlm() { return !!this.health?.liveLlm; }

  async init() {
    try {
      const res = await fetch('api/health', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.health = await res.json();
      this.mode = 'live';
      await this.refresh();
    } catch {
      this.mode = 'simulation';
      this.health = { mode: 'simulation', liveLlm: false, banner: 'Simulation Mode — Live LLM inference unavailable.' };
      this.engine = new GovernanceEngine({ mode: 'simulation' });
      try { const saved = localStorage.getItem(LS_KEY); if (saved) this.engine.load(JSON.parse(saved)); } catch { /* ignore */ }
      this.orchestrator = new Orchestrator({ engine: this.engine, llm: null });
      this.syncLocal();
    }
    this.emit();
    return this;
  }

  syncLocal() {
    this.state = { ...this.engine.snapshot(), agents: AGENT_SPECS, policy: POLICY, health: this.health };
    try { localStorage.setItem(LS_KEY, JSON.stringify(this.engine.state)); } catch { /* ignore */ }
  }

  async refresh() {
    if (this.mode !== 'live') { this.syncLocal(); this.emit(); return this.state; }
    const res = await fetch('api/state', { cache: 'no-store' });
    this.state = await res.json();
    this.emit();
    return this.state;
  }

  async command(type, payload = {}, { actorId, expectedPlanVersion } = {}) {
    const actor = actorId || this.actorProvider();
    this.busy = true; this.emit();
    let result;
    try {
      if (this.mode === 'live') {
        const res = await fetch('api/command', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Actor-Id': actor }, body: JSON.stringify({ type, payload, expectedPlanVersion }) });
        const body = await res.json();
        if (body.state) this.state = body.state;
        result = body.result || { ok: false, error: body.error || `HTTP ${res.status}` };
      } else {
        result = await this.orchestrator.dispatch(actor, type, payload);
        this.syncLocal();
      }
    } catch (err) {
      result = { ok: false, error: `Backend unreachable: ${err.message}` };
    } finally {
      this.busy = false;
    }
    this.lastResult = { type, actor, ...result, at: Date.now() };
    this.emit();
    return result;
  }

  person(id) { return id === this.state?.operations?.id ? this.state.operations : this.state?.travellers?.find(t => t.id === id); }
  openProposals(type) { return Object.values(this.state?.proposals || {}).filter(p => (!type || p.type === type) && ['AWAITING_APPROVAL', 'ESCALATED', 'VALIDATION_FAILED'].includes(p.status)); }
  latestProposal(type) { return Object.values(this.state?.proposals || {}).filter(p => p.type === type).pop() || null; }
}

export const governance = new GovernanceClient();
