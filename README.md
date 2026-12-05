# Group Trip Orchestrator — Governed Multi-Agent Travel Planning Proof of Concept

[![MAAO Track A](https://img.shields.io/badge/MAAO%20Track%20A-Functional%20POC-blue.svg)]()
[![License](https://img.shields.io/badge/license-MIT-green.svg)]()

**Group Trip Orchestrator** is a governed, seven-agent collaborative group travel planning proof of concept developed for **Managing Autonomous and Agentic Organizations (MAAO)** at **IIM Lucknow** (Track A: Functional Proof of Concept / Working Prototype).

> **Core Design Principle:** **LLM proposes. Rules verify. Humans approve. System executes.**

- **Repository**: https://github.com/Abhi-1016/group-trip-orchestrator
- **Live Static Preview (Simulation Mode)**: https://abhi-1016.github.io/group-trip-orchestrator/

---

## 1. Project Overview & MAAO Track A Alignment

Group travel planning across 4–5 friends suffers from multi-stakeholder coordination friction: conflicting schedules, hidden individual budget ceilings, majority voting steamrolling minority constraints, premature hotel bookings without confirmed flights, and opaque automated execution.

**Group Trip Orchestrator** implements:

- **Redistribution of Decision Rights**: Seven specialized agents have scoped advisory and preparation rights; only humans (Individual Travellers, Trip Admin, Operations) hold binding approval authority.
- **Human-in-the-Loop Governance**: Explicit workflow states (`Awaiting human approval`, `Validation failed`, `Approved`, `Rejected`, `Executed`, `Escalated`), a persistent 72-hour planning lock countdown, and an authoritative Emergency Kill Switch (**Pause Autonomous Execution**).
- **Delegated Financial Authority**: Individual **Group Wallet** authorizations via **Simulated Payment Gateway** with HMAC-SHA256 signed approvals, integer INR/paise validation, and proposal-version invalidation on material changes.
- **Transparency & Auditability**: Both an embedded `#tab-preview-governance` tab and a full **Governance Console** modal displaying Live Agent Activity Trace, hash-chained/append-only redacted JSONL audit logs, monitoring metrics, and explicit synthetic-data / live-vs-simulation mode banners.

---

## 2. Seven-Agent System Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/AGENT_SPECIFICATIONS.md](docs/AGENT_SPECIFICATIONS.md) for the full Mermaid diagram and detailed agent contracts.

1. **Orchestrator** (`Deterministic Coordinator`): Coordinates specialized agents, tracks `planVersion` / `proposalVersion`, manages workflow dependencies, and enforces escalation gates & kill switch checks.
2. **Preference Agent** (`Hybrid`): Normalizes structured and natural-language preferences, separating non-negotiable hard constraints from soft preferences.
3. **Consensus Agent** (`Deterministic Multi-Factor Engine`): Gates feasibility with Rule 1 (hard constraints override majority votes) and computes dynamic weighted scores (`js/agents/scoring.js`, `js/agentic/scoring.js`).
4. **Scheduler Agent** (`Live LLM — Workflow A + Deterministic Validator`): Synthesizes optimal dates across member calendars and catalog flights via `POST /agent`.
5. **Payment Agent** (`Integer Ledger + Live LLM — Workflow B`): Computes exact integer splits, enforces individual spending caps (Rule 3), and generates personalized budget-escalation explanations via `POST /agent`.
6. **Booking Agent** (`Deterministic Guarded Executor`): Executes simulated bookings in strict dependency order (flights before accommodation — Rule 5) after verifying human approvals & kill switch state.
7. **Support Agent** (`Deterministic Policy + Live LLM — Workflow C`): Monitors simulated disruptions, ranks recovery strategies constrained to catalog options, and escalates refunds above ₹5,000 to Operations (Rule 4).

---

## 3. Implemented vs. Simulated Capabilities

| Capability | Status | Details |
|---|---|---|
| **Server-Side LLM Inference** | **Genuine (Live API)** | `POST /agent` calls Google Gemini (`gemini-3.5-flash-lite`), OpenAI, or Anthropic via `server/llm-provider.js` and `backend/llm-provider.js`. |
| **JSON Schema & Policy Guardrails** | **Genuine (Deterministic)** | `Ajv` schema validation + `js/governance/policy-engine.js` & `js/agentic/rule-engine.js` enforcing Rules 1–6 across backend and frontend. |
| **Kill Switch, Audit Log & Prompt Logging** | **Genuine (Authoritative)** | Server-enforced kill switch (`HTTP 403`/`409`), HMAC-SHA256 approval signatures, persistent runtime state, and redacted JSONL logs in `logs/`. |
| **Dynamic Consensus Scoring** | **Genuine (Calculated)** | Computes hard feasibility and interactive weighted scores from member budgets, diets, pace, and calendar overlap. |
| **Travel Inventory, PNRs & Payments** | **Simulated (Academic POC)** | Flights, hotels, cabs, activity passes, and Group Wallet / Simulated Payment Gateway settlements use synthetic datasets; zero real payments or bookings are executed. |

---

## 4. Repository Structure

```
├── index.html                  # App shell, transparency & governance control bar
├── css/                        # gto-theme.css (core UI), governance.css (Governance Console/bar)
├── js/
│   ├── app.js                  # Entry point, persona switcher, governance bar wiring
│   ├── trip-state.js           # Unified reactive store bridging workspace & server governance
│   ├── trip-data.js            # Synthetic trip inventory, policies, 5-friend demo profile
│   ├── agentic/                # Server-authoritative governance engine, integer paise, HMAC client
│   ├── governance/             # Policy config, deterministic Rule 1–6 validators, schemas
│   ├── agents/                 # Agent contracts, TripOrchestrator, dynamic scoring engine
│   ├── components/             # Permission matrix, booking console, interactive scoring, chat/itinerary
│   └── views/                  # Split workspace (fullscreen-chat.js), governance-panels.js, governance-console.js
├── server/                     # app.js (authoritative API), llm-provider.js, env.js, logger.js
├── backend/                    # agent-handler.js (Ajv + Workflow A/B/C), governance-store.js, validator.js, logger.js
├── scratch/                    # Unified server.js entrypoint & automated verification suites
├── scripts/                    # run-all-tests.js, export-logs.js, generate-docs.mjs
└── docs/                       # Architecture, agent specs, governance rules, prompts, demo guide, test results
```

---

## 5. Local Setup & Startup Instructions

### Live Agentic Mode (Full Backend + Live LLM)
```bash
git clone https://github.com/Abhi-1016/group-trip-orchestrator.git
cd group-trip-orchestrator
npm install            # installs Ajv schema validator (use npm.cmd in restricted PowerShell)
cp .env.example .env   # set LLM_PROVIDER, LLM_API_KEY, LLM_MODEL
node scratch/server.js
```
Open `http://localhost:8080/index.html` (or set `PORT=8089` if `8080` is occupied). The header status pill displays **`Live LLM Mode (<provider> / <model>)`**.

### Static / Simulation Mode (GitHub Pages Compatible)
If served statically without `scratch/server.js` (or with no `LLM_API_KEY` configured), `/api/health` is unavailable and the application automatically enters **`Simulation Mode — Live LLM inference unavailable`**, using clearly labelled deterministic fallbacks.

| Variable | Default | Purpose |
|---|---|---|
| `LLM_PROVIDER` | `gemini` | Provider (`gemini`, `openai`, `anthropic`) |
| `LLM_API_KEY` | — | Server-side API key; never sent to browser JS or committed |
| `LLM_MODEL` | `gemini-3.5-flash-lite` | Model identifier |
| `LLM_TIMEOUT_MS` | `25000` | Per-call request timeout |
| `AGENT_RATE_LIMIT_PER_MIN` | `30` | Per-IP rate limit on agent workflows |
| `PORT` | `8080` | HTTP server port |

---

## 6. Testing, Verification & Prompt Log Export

```bash
# Run all automated suites across both governance engines & UI/state modules
npm test               # node scripts/run-all-tests.js

# Run live LLM verification (requires valid LLM_API_KEY in .env)
node scratch/test-live-llm-workflows.mjs
node scratch/test-agentic-live-llm.mjs

# Export sanitized prompt/response and audit logs for academic appendix
npm run export-logs -- docs/examples/exported-appendix.json
```

See [docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md), [docs/GOVERNANCE.md](docs/GOVERNANCE.md), [docs/PROMPT_DOCUMENTATION.md](docs/PROMPT_DOCUMENTATION.md), and [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md).

---

## 7. Security, Privacy & Known Limitations

- The LLM API key lives exclusively in server-side `.env` (gitignored); `.env`, `.git/`, `logs/`, `data/runtime/`, `server/`, and `backend/` are blocked from static HTTP access.
- Server logs redact API keys, bearer tokens, emails, phone numbers, and UPI IDs automatically.
- User personas (`Kabir`, `Priya`, `Rohan`, `Tanya`, `Aditi`, `Operations Desk`) use a simulated perspective switcher (`X-Actor-Id`) for demonstration rather than OAuth/SSO sessions; production deployment would bind `X-Actor-Id` to verified session tokens.
- All travel inventory, PNRs, disruption events, and Group Wallet balances are synthetic academic data; no real financial transactions are executed.
