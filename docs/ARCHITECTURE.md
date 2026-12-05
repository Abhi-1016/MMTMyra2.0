# Group Trip Orchestrator — System Architecture

## 1. Fundamental Design Principle

> **LLM proposes. Rules verify. Humans approve. System executes.**

Group Trip Orchestrator separates probabilistic natural-language reasoning from deterministic policy enforcement, human decision rights, and simulated execution. No LLM response can mutate trip budgets, override hard member constraints, or commit simulated transactions without passing JSON schema validation (`Ajv` and strict structural checks), deterministic policy verification, and explicit human approval gates.

## 2. Unified Architecture Diagram

```mermaid
flowchart TD
    UI["Browser UI (index.html, fullscreen-chat.js, governance-panels.js, governance-console.js)"]
    Home["Home Search & 5-Friend Demo Launcher (home-view.js)"]
    Store["Unified Client State Store (js/trip-state.js)"]
    ClientBridge["Authoritative Governance Client (js/agentic/client.js)"]
    Orch["Client Orchestrator (js/agents/orchestrator.js)"]

    subgraph Agents["Seven-Agent System"]
        Coordinator["Orchestrator (Deterministic Routing & Dependency Gates)"]
        Pref["Preference Agent (Deterministic Constraint Extraction)"]
        Cons["Consensus Agent (Dynamic Multi-Factor Scoring)"]
        Sched["Scheduler Agent (Live LLM Workflow A + Rule Validator)"]
        Pay["Payment Agent (Integer INR/Paise Ledger + Live LLM Workflow B)"]
        Book["Booking Agent (Guarded Simulated Executor)"]
        Supp["Support Agent (Disruptions + Live LLM Workflow C)"]
    end

    Server["Unified Node HTTP Server (scratch/server.js)"]
    AppAPI["Authoritative Engine API (server/app.js + HMAC Signing + 403/409)"]
    BackendAPI["Ajv Agent Handler (backend/agent-handler.js + governance-store.js)"]
    Rules["Deterministic Policy Engines (js/governance/policy-engine.js & js/agentic/rule-engine.js)"]
    LLM["Multi-Provider Adapter (server/llm-provider.js & backend/llm-provider.js: Gemini / OpenAI / Anthropic)"]
    Logs["Redacted Append-Only Logs (logs/agent-interactions.jsonl, logs/audit.jsonl, logs/audit-log.jsonl)"]

    Home --> Store
    UI --> Store
    Store <--> ClientBridge
    Store <--> Orch
    Orch --> Agents
    UI --> Rules
    ClientBridge -- "Live Mode (/api/state, /api/command, POST /agent)" --> Server
    Orch -- "Live Mode (POST /agent)" --> Server
    ClientBridge -. "Static Host Fallback (No Backend)" .-> Rules
    Server --> AppAPI
    Server --> BackendAPI
    AppAPI --> Rules
    BackendAPI --> Rules
    AppAPI --> LLM
    BackendAPI --> LLM
    AppAPI --> Logs
    BackendAPI --> Logs
```

## 3. Core Architectural Layers

1. **Presentation & Transparency Layer (`index.html`, `css/gto-theme.css`, `css/governance.css`, `js/views/*`)**
   - Preserves the split-screen collaborative workspace alongside BOTH the sticky top transparency/governance control bar (`#gto-governance-bar`, **Governance Console** drawer) and the embedded `#tab-preview-governance` tab & interactive consensus scoring sliders (`#tab-preview-intel`).
   - Displays persistent synthetic-data disclosures and authoritative `Live LLM Mode (<provider> / <model>)` vs `Simulation Mode — Live LLM inference unavailable` vs `SYSTEM PAUSED` indicators.

2. **Client State & Agent Engine (`js/trip-state.js`, `js/agents/*`, `js/agentic/*`, `js/governance/*`)**
   - Unifies reactive workspace state with `GovernanceEngine` (`js/agentic/governance-engine.js`), integer-paise/INR math (`money.js`, `toIntegerInr`), `POLICY_CONFIG` / `POLICY`, and Rules 1–6 (`policy-engine.js`, `rule-engine.js`).

3. **Unified Node Backend (`scratch/server.js`, `server/*`, `backend/*`)**
   - Supports dual `POST /agent` contracts (`{ agentName, taskType, ... }` via `backend/agent-handler.js` with `Ajv` schemas, and `{ agent, task, expectedPlanVersion }` via `server/app.js` with `X-Actor-Id` authentication, `409` stale-state rejection, `403` RBAC enforcement, `429` rate limiting, and `HMAC-SHA256` approval tokens).
   - Supports `gemini`, `openai`, and `anthropic` via environment variables (`LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL`), keeps secrets strictly server-side, redacts PII/tokens in JSONL logs, and blocks HTTP static access to `.env`, `.git/`, `logs/`, `data/runtime/`, `server/`, and `backend/`.
