# Group Trip Orchestrator — Governed Multi-Agent Travel Planning Proof of Concept

[![MAAO Track A](https://img.shields.io/badge/MAAO%20Track%20A-Functional%20POC-blue.svg)]()
[![License](https://img.shields.io/badge/license-MIT-green.svg)]()

**Group Trip Orchestrator** is a governed, seven-agent collaborative group travel planning proof of concept developed for **Managing Autonomous and Agentic Organizations (MAAO)** at **IIM Lucknow** (Track A: Functional Proof of Concept / Working Prototype).

> **Core Design Principle:** **LLM proposes. Rules verify. Humans approve. System executes.**

---

## 1. Project Overview & Business Problem

Group travel planning across 4–5 friends suffers from multi-stakeholder coordination friction: conflicting work schedules, hidden individual budget ceilings, majority voting steamrolling minority constraints, premature hotel reservations without confirmed flights, and opaque automated actions.

**Group Trip Orchestrator** addresses these organizational decision-rights challenges through ontological reversal (agents coordinate workflow drafts while humans retain binding financial and schedule authority) and deterministic policy enforcement.

## 2. MAAO Track A Alignment

- **Redistribution of Decision Rights**: Seven specialized agents have scoped advisory/preparation rights; only humans (Individual Travellers, Group Admin, Operations) hold binding approval authority.
- **Human-in-the-Loop Governance**: Explicit workflow states (`Proposed`, `Validation failed`, `Awaiting human approval`, `Approved`, `Rejected`, `Executed`, `Escalated`), 72-hour planning lock, and an authoritative Emergency Kill Switch.
- **Delegated Financial Authority**: Individual **Group Wallet** authorizations via **Simulated Payment Gateway**; administrators cannot approve another traveller's payment share, and material changes invalidate prior approvals.
- **Transparency & Auditability**: Live Agent Activity Trace panel, append-only redacted JSONL interaction & audit logs, and explicit synthetic-data / live-vs-simulation mode banners.

## 3. Seven-Agent System Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/AGENT_SPECIFICATIONS.md](docs/AGENT_SPECIFICATIONS.md) for the full Mermaid diagram and agent contracts.

1. **Orchestrator** (`Deterministic Coordinator`): Coordinates specialized agents, tracks `proposalVersion`, manages workflow dependencies, and enforces escalation gates.
2. **Preference Agent** (`Hybrid`): Captures structured & natural-language preferences, separating non-negotiable hard constraints from soft preferences.
3. **Consensus Agent** (`Deterministic Multi-Factor Engine`): Gates feasibility with Rule 1 and ranks options using dynamic weighted scoring (`js/agents/scoring.js`).
4. **Scheduler Agent** (`Live LLM — Workflow A + Deterministic Validator`): Synthesizes optimal dates across member calendars and dataset flights via `POST /agent`.
5. **Payment Agent** (`Integer Ledger + Live LLM — Workflow B`): Computes exact integer INR splits, enforces individual spending caps, and generates personalized escalations via `POST /agent`.
6. **Booking Agent** (`Deterministic Guarded Executor`): Executes simulated bookings in strict dependency order (flights before hotels) after verifying approvals & kill switch.
7. **Support Agent** (`Deterministic Policy + Live LLM — Workflow C`): Monitors simulated disruptions, maps downstream itinerary impact, and escalates above-threshold changes/refunds.

## 4. Implemented vs. Simulated Capabilities

| Capability | Status | Details |
|---|---|---|
| **Server-Side LLM Inference** | **Genuine (Live API)** | `POST /agent` calls Google Gemini (`gemini-3.5-flash-lite`), OpenAI, or Anthropic via `backend/llm-provider.js`. |
| **JSON Schema & Policy Guardrails** | **Genuine (Deterministic)** | `Ajv` schema validation + `js/governance/policy-engine.js` enforcing Rules 1–6 on both backend and frontend. |
| **Kill Switch, Audit Log & Prompt Logging** | **Genuine (Authoritative)** | Server-enforced kill switch (`HTTP 423`), 72h lock, and redacted JSONL logs in `logs/`. |
| **Dynamic Consensus Scoring** | **Genuine (Calculated)** | Computes feasibility and weighted scores from actual member budgets, diets, pace, and calendar overlap. |
| **Travel Inventory, PNRs & Payments** | **Simulated (Academic POC)** | Flights, hotels, cabs, activity passes, and Group Wallet / Simulated Payment Gateway settlements use synthetic datasets; zero real payments or external booking APIs are executed. |

## 5. LLM Integration & API Configuration

The backend (`scratch/server.js`) exposes `POST /agent` and keeps API keys strictly server-side:

- **Supported Providers**: `gemini` (default), `openai`, `anthropic` (`backend/llm-provider.js`).
- **Environment Variables**:
  - `LLM_PROVIDER=gemini`
  - `LLM_API_KEY=<your-server-side-key>`
  - `LLM_MODEL=gemini-3.5-flash-lite`
  - `PORT=8080`
- Copy `.env.example` to `.env` (`.env` is gitignored and never exposed to browser JS or committed).

## 6. Local Setup & Startup Instructions

### Live Agentic Mode (Full Backend + Live LLM)
```bash
npm install
cp .env.example .env   # Add your LLM_API_KEY inside .env
node scratch/server.js
```
Open `http://localhost:8080/index.html`. The top banner will display `Live LLM Mode`.

### Static / Simulation Mode (GitHub Pages Compatible)
If served statically without `scratch/server.js` (or with no `LLM_API_KEY` configured), `/api/health` is unavailable and the application automatically enters **`Simulation Mode — Live LLM inference unavailable`**, using clearly labelled deterministic fallbacks.

## 7. Demonstration & Governance Quick Reference

- **5-Friend Demo**: Follow [docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md) or click **`👥 Initialize 5-Friend Demo`** on the home page.
- **Governance Rules & Monitoring**: See [docs/GOVERNANCE.md](docs/GOVERNANCE.md) for Rules 1–6, the Decision Rights Matrix, 72-hour lock, Kill Switch, and the 4 monitoring alert thresholds (`Audit Error > 1%`, `Approval Rate < 80%`, `Invite Acceptance < 40%`, `Payment Failure > 10%`).

## 8. Testing & Prompt Log Export

```bash
# Run all automated suites (15 existing/updated suites + 15-scenario governance suite + live LLM suite)
npm test

# Run the 15-scenario governance suite (mocked LLM fixtures)
node scratch/test-agentic-governance-suite.mjs

# Run live LLM verification (requires valid LLM_API_KEY in .env)
node scratch/test-live-llm-workflows.mjs

# Export sanitized prompt/response and audit logs for academic appendix
npm run export-logs -- docs/examples/exported-appendix.json
```

See [docs/PROMPT_DOCUMENTATION.md](docs/PROMPT_DOCUMENTATION.md) and [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md) for detailed results.

## 9. Known Limitations

- User personas (`Kabir`, `Priya`, `Rohan`, `Tanya`, `Aditi`) use a simulated perspective switcher rather than real OAuth/session authentication; server-side role and decision-rights checks validate the actor identity supplied in requests.
- Travel inventory, fares, weather radar, PNRs, and Group Wallet balances are synthetic academic data.
- Live LLM inference requires running the Node backend (`node scratch/server.js`) with a valid API key; static GitHub Pages runs in labelled Simulation Mode.
