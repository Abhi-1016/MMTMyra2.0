# Group Trip Orchestrator — Governed Multi-Agent Group Travel Planning

> **Academic proof of concept** (MAAO capstone, IIM Lucknow — Track A: Functional Proof of Concept). Simulated travel inventory, bookings and payments. Live AI reasoning is used in enabled agent workflows. No real financial transactions are executed.

Group Trip Orchestrator coordinates a group trip with **seven agents** (Orchestrator, Preference, Consensus, Scheduler, Payment, Booking, Support) under a governance model:

**LLM proposes. Rules verify. Humans approve. System executes.**

- **Live LLM (Google Gemini, server-side)** for date synthesis, personalised budget-escalation messages and disruption recovery ranking — every output is schema- and rule-validated against current state, retried once, and otherwise replaced by a clearly labelled deterministic fallback.
- **Deterministic guardrails**: hard constraints override majority votes, 72-hour planning lock, individual spending caps, ₹5,000 Operations threshold, flight → hotel → cab dependencies, plan-version invalidation of approvals.
- **Human decision rights**: each traveller confirms their own preferences and signs their own payment share (HMAC-verified); the admin approves dates; Operations approves above-threshold refunds; agents can never approve or impersonate.
- **Transparency**: Governance Console with approvals, agent trace (provenance: `live-llm`, `deterministic-rule`, `fallback-simulation`, `simulation`, `human`), hash-chained audit log, live monitoring, agent specs, and a server-enforced **Pause Autonomous Execution** kill switch.
- **Static hosting still works**: without the backend (e.g. GitHub Pages) the same engine runs in the browser in **Simulation Mode — Live LLM inference unavailable.**

---

## 🌟 Existing Journey Features (retained)

### 1. Conversational Itinerary Builder with `@Orchestrator`
- **Natural Language Parsing**: Tag `@Orchestrator` in group chat to swap macro days (e.g. `@Orchestrator swap Day 2 and Day 3`), choose day-specific activities (`@Orchestrator add Nohkalikai trek for Day 2`), or slot authentic regional meals.
- **Micro & Macro Itinerary Reorganizer**: Instant reactive re-indexing of destinations, hotels, distances, and timeline stops without screen reloads.

### 2. Multi-Stage Gated Collaboration Workflow
1. **Seasonal Consensus**: Group voting across best travel windows with real-time consensus tracking.
2. **Interactive Month Calendar**: 31-day dropdown calendar with member availability heatmaps, flight surge indicators, and AI optimal date recommendations.
3. **Macro Overview**: Visual destination cards with zero-backtracking day routing.
4. **Activity Selection**: Curated per-day candidate activities with budget ceiling guardrails.
5. **Local Cuisines & Markets**: Regional food slotting with geographic route coordination and meal timing anchors.
6. **Group Wallet Accounts**: Individual ₹25,000 vault contributions, agentic AI chat nudges for pending members, and Admin approval pool gates.
7. **Multimodal Transit Booking**: Departure city selection (DEL, BLR, BOM, CCU), multimodal cards (Flights, Trains, Cars) with individual transit mode overrides and group voting.
8. **Multi-Location Stays**: GTO-curated 3-hotel packages across travel hubs (Shillong & Cherrapunji).
9. **Sightseeing Fleet & Passes**: Chauffeur-driven Innova Crysta (Biplab Sangma) and QR entry passes.
10. **Ubiquitous Skip Options**: Every booking stage (Transit, Hotels, Cabs, Activities) features an unambiguous skip option.
11. **Central Group Travel Repository (`trip_locker`)**: Consolidated vault with boarding passes, hotel vouchers, live GPS chauffeur tracker, Group Wallet escrow ledger, and complete master schedule.

### 3. Visual Preview & Master Itinerary Gating
- **Pre-Cuisine Stage**: Visual showcase highlighting key scenic places and planned activities with high-resolution imagery.
- **Post-Cuisine Stage**: Unlocks the complete chronological Master Itinerary Schedule.
- **1-Click PDF Export**: Clean, print-ready PDF generation formatted for standard paper and offline travel access.

### 4. Post-Booking Resilience & Disruption Radar
- **Smart Cancellation Simulator**: Member-specific penalty breakdowns (airline, hotel, cab, activity) with net refund calculation into Group Wallet vaults.
- **Support Agent Live Disruption Radar**: Proactive flight delay notifications (e.g., +150 min delay) with 3 downstream replanning strategies (Minimal Disruption, Optimised Replan, Cost-Minimising).

---


---

## 🚀 Quick Start

Requires [Node.js](https://nodejs.org/) 20+. No npm dependencies.

```bash
git clone https://github.com/Abhi-1016/MMTMyra2.0.git
cd MMTMyra2.0
cp .env.example .env     # optional: set LLM_API_KEY (Google Gemini) for live agent reasoning
npm start                # node scratch/server.js
```

Open http://localhost:8080/index.html. The header shows **Live LLM · <model>** or **Simulation Mode**. Follow [docs/DEMO_GUIDE.md](docs/DEMO_GUIDE.md) for the 10-minute governed demo.

| Variable | Default | Purpose |
|---|---|---|
| `LLM_PROVIDER` | `gemini` | Provider (Gemini implemented) |
| `LLM_API_KEY` | — | Server-side key; never sent to the browser or committed |
| `LLM_MODEL` | `gemini-3.5-flash-lite` | Model id |
| `LLM_TIMEOUT_MS` | `25000` | Per-call timeout |
| `AGENT_RATE_LIMIT_PER_MIN` | `30` | Per-IP limit for agent workflows |

## 🧪 Tests

```bash
npm test          # all offline suites: 15 governance scenarios, backend HTTP, legacy journey suites
npm run test:live # live Gemini scenarios (needs LLM_API_KEY)
npm run export-logs   # redacted audit/trace/LLM logs → exports/
```

Results: [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md).

## 📚 Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Agent specifications](docs/AGENT_SPECIFICATIONS.md) (generated from code: `node scripts/generate-docs.mjs`)
- [Governance](docs/GOVERNANCE.md)
- [Prompt documentation](docs/PROMPT_DOCUMENTATION.md)
- [Demo guide](docs/DEMO_GUIDE.md)
- [Test results](docs/TEST_RESULTS.md)

## 📁 Repository Structure

```
├── index.html                  # App shell + governance bar
├── css/                        # gto-theme.css (existing design), governance.css (console/bar)
├── js/
│   ├── app.js                  # Entry point, router, governance wiring
│   ├── trip-state.js           # Existing journey store, routed through governance when attached
│   ├── trip-data.js            # Synthetic inventory
│   ├── agentic/                # policy, rule engine, schema, scoring, governance engine, agents, client
│   └── views/                  # Journey views + governance-console.js
├── server/                     # app.js (routes), llm-provider.js, logger.js, env.js
├── scratch/                    # server.js entrypoint + test suites
├── scripts/                    # export-logs.mjs, generate-docs.mjs
└── docs/
```

## 🔒 Security & Privacy

- The LLM key lives only in the server's `.env` (git-ignored); the browser never sees it.
- Logs redact keys, tokens, emails, phone numbers and UPI ids; runtime state and logs are git-ignored.
- Server-side authorisation on every command; 64 KiB body limit; rate limiting; static server blocks `.env`, `.git`, `data/`, `logs/`, `server/`.
- Personas (`X-Actor-Id`) are simulated identities for the prototype; production would use authenticated sessions.
- All bookings, payments, wallets and disruptions are simulated. No real money moves.

## 🌐 Deployment

`.github/workflows` deploys the static site to GitHub Pages (Simulation Mode). Live LLM mode requires running the Node server (`npm start`) with `LLM_API_KEY` set.
