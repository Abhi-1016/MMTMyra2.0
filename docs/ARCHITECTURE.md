# Group Trip Orchestrator — System Architecture

## 1. Fundamental Design Principle

> **LLM proposes. Rules verify. Humans approve. System executes.**

Group Trip Orchestrator separates probabilistic natural-language reasoning from deterministic policy enforcement, human decision rights, and simulated execution. No LLM response can mutate trip budgets, override hard member constraints, or commit simulated transactions without passing Ajv schema validation, deterministic policy checks, and explicit human approval gates.

## 2. Architecture Diagram

```mermaid
flowchart TD
    UI["Browser UI (index.html, fullscreen-chat.js, governance-panels.js)"]
    Home["Home Search & 5-Friend Demo Launcher (home-view.js)"]
    State["Shared Client State Store (js/mmt-state.js)"]
    Orch["Orchestrator Coordinator (js/agents/orchestrator.js)"]

    subgraph Agents["Six Specialized Agents"]
        Pref["Preference Agent\n(Hybrid: Rules + Optional LLM)"]
        Cons["Consensus Agent\n(Deterministic Dynamic Scoring)"]
        Sched["Scheduler Agent\n(Live LLM Date Synthesis)"]
        Pay["Payment Agent\n(Integer Ledger + Live LLM Escalation)"]
        Book["Booking Agent\n(Guarded Simulated Executor)"]
        Supp["Support Agent\n(Disruptions + Live LLM Recovery)"]
    end

    subgraph Governance["Deterministic Governance Layer (js/governance/)"]
        Ajv["Ajv JSON Schema Validator (schemas.js / validator.js)"]
        Rules["Policy Rule Engine (policy-engine.js)\nR1: Hard Constraints > Majority\nR2: 72-Hour Plan Lock\nR3: Individual Spending Cap\nR4: Financial Threshold\nR5: Flight-First Dependency\nR6: Structured Output Validation"]
        KS["Emergency Kill Switch & 72h Lock Store"]
    end

    subgraph Backend["Node.js Backend (scratch/server.js & backend/)"]
        API["POST /agent | /api/governance/* | /api/health"]
        LLM["Multi-Provider LLM Adapter (Gemini / OpenAI / Anthropic)"]
        Logs["Redacted Append-Only JSONL Logs\n(logs/agent-interactions.jsonl & audit-log.jsonl)"]
    end

    Human["Human Decision Authority\n(Travellers, Group Admin, Operations)"]
    SimExec["Simulated Execution Layer\n(Group Wallet & Simulated Payment Gateway)"]

    Home --> State
    UI <--> State
    State <--> Orch
    Orch --> Pref & Cons & Sched & Pay & Book & Supp
    Sched & Pay & Supp <--> API
    API --> Ajv --> LLM
    LLM --> Ajv --> Rules
    Orch --> Rules
    Rules --> KS
    Rules --> Human
    Human -->|Explicit Approval w/ Actor & Version| SimExec
    API --> Logs
    SimExec --> State
```

## 3. Component Breakdown

| Layer | Files | Implementation Status |
|---|---|---|
| **Frontend Workspace** | `index.html`, `js/app.js`, `js/views/*`, `js/components/*` | Implemented; connects to `/api/health` and `/agent` when served by Node, or runs in clearly labelled Simulation Mode on static GitHub Pages. |
| **Shared Governance Engine** | `js/governance/policy-config.js`, `js/governance/schemas.js`, `js/governance/policy-engine.js` | Implemented deterministically in pure ES modules shared across browser and Node. |
| **Multi-Agent Layer** | `js/agents/agent-specs.js`, `js/agents/scoring.js`, `js/agents/orchestrator.js` | Implemented 7-agent coordinator with dynamic scoring and real trace/audit generation. |
| **Backend API & Security** | `scratch/server.js`, `backend/env.js`, `backend/llm-provider.js`, `backend/validator.js`, `backend/agent-handler.js`, `backend/governance-store.js`, `backend/logger.js` | Implemented server-side API key isolation, Ajv validation, rate limiting, 1 MB payload cap, redacted JSONL logging, and authoritative execution gates. |
| **Simulated Travel Inventory** | `js/mmt-data.js`, `js/data.js` | Explicitly synthetic travel catalog, simulated Group Wallet balances, and simulated PNRs/vouchers. |
