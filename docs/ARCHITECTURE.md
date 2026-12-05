# Architecture

> Principle: **LLM proposes. Rules verify. Humans approve. System executes.**

## Components

```
Browser (index.html, js/app.js, js/trip-state.js, js/views/*)
   │  existing journey UI (chat workspace, calendar, wallet, bookings, radar)
   │  + governance bar (banner, mode, 72h lock, plan version, kill switch)
   │  + Governance Console (approvals, workflows, trace, monitoring, audit, agents)
   ▼
js/agentic/client.js  ── GET api/health ok? ──► LIVE: POST api/command | POST /agent  (X-Actor-Id)
                       └─ otherwise ─────────► SIMULATION: in-browser GovernanceEngine + Orchestrator (localStorage)

Node server (scratch/server.js → server/app.js, zero npm dependencies)
   ├─ security: 64 KiB body limit, per-IP rate limit, path-traversal + secret-file blocking, serialised mutations
   ├─ Orchestrator (js/agentic/agents.js) ── 7 agents
   │     ├─ Scheduler / Payment(message) / Support ──► server/llm-provider.js ──► Gemini generateContent
   │     │        └─ parse → schema (schema.js) → semantic rules (rule-engine.js) → retry → labelled fallback
   │     └─ Preference / Consensus (scoring.js) / Booking / Orchestrator: deterministic
   ├─ GovernanceEngine (governance-engine.js): authoritative state, authorisation, proposals,
   │     approvals, HMAC payment consents, plan versions, kill switch, 72h lock, wallet ledger, trace, audit
   ├─ persistence: data/runtime/state.json (git-ignored), HMAC key data/runtime/signing.key
   └─ logs: logs/audit.jsonl, logs/agent-interactions.jsonl (redacted, git-ignored)
```

The same `GovernanceEngine` and `Orchestrator` modules run in Node (authoritative) and in the browser (Simulation Mode only), so static GitHub Pages hosting keeps working without a backend and is clearly labelled.

## Modules

| File | Role |
|---|---|
| `js/agentic/policy.js` | All thresholds, roles, scoring weights, monitoring limits, booking dependency graph |
| `js/agentic/money.js` | Integer-paise arithmetic, INR formatting |
| `js/agentic/catalog.js` | Read-only adapter over synthetic inventory in `js/trip-data.js`; seeds 5 synthetic travellers + Operations |
| `js/agentic/rule-engine.js` | Deterministic validators: dates, flights, hard constraints, caps, thresholds, dependencies, recovery |
| `js/agentic/schema.js` | Dependency-free JSON-schema subset validator + strict JSON parser + output schemas |
| `js/agentic/scoring.js` | Dynamic destination scoring (hard feasibility separated from weighted soft score) |
| `js/agentic/governance-engine.js` | State machine, commands, authorisation, proposals, approvals, audit (hash-chained), trace, monitoring |
| `js/agentic/agents.js` | Agent specs, prompts, Orchestrator routing, LLM call pipeline, deterministic fallbacks |
| `js/agentic/client.js` | Browser client: live/simulation selection, command dispatch, subscriptions |
| `js/views/governance-console.js` | Governance Console UI |
| `server/app.js` | HTTP routes, HMAC signer, persistence, rate limiting, static serving |
| `server/llm-provider.js` | Gemini provider (timeouts, 429/5xx/empty-output handling), fixture provider for tests |
| `server/logger.js` | JSONL logger with redaction of keys, tokens, emails, phone numbers, UPI ids |

## HTTP API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Mode (`live`/`simulation`), provider/model, policy version — never the key |
| GET | `/api/state` | Public snapshot: travellers, plan, proposals, approvals, bookings, wallet, derived shares, agents, policy |
| GET | `/api/trace?filter=all\|llm\|rule\|human\|exceptions\|executed` | Agent trace |
| GET | `/api/audit` | Append-only, hash-chained audit events |
| GET | `/api/monitoring` | Four dynamic metrics with Normal/Warning/Critical/Insufficient data |
| POST | `/api/command` | `{type, payload, expectedPlanVersion?}` + `X-Actor-Id` — every human/agent command |
| POST | `/agent` | `{agent, task, payload, expectedPlanVersion?}` + `X-Actor-Id` — agent workflows (`scheduler:synthesize_dates`, `preference:analyse`, `consensus:score`, `consensus:close_vote`, `support:trigger_disruption`, `booking:execute`, `payment:approve_share`) |
| POST | `/api/demo/reset` | Admin-only reset of synthetic state |

Status codes: 400 invalid/malformed, 401 missing actor, 403 authorisation denied, 409 stale plan version, 413 body too large, 429 rate limited.

## Identity model

This is an academic prototype without real login. The persona selector sends `X-Actor-Id`; the backend authorises every command against that persona's role (admin / member / operations) and ownership (a traveller can only act on their own preferences, consent and refunds). Agents are not actors: an agent name as `X-Actor-Id` is rejected, so agents cannot impersonate approvers. Production would replace `X-Actor-Id` with authenticated sessions.

## Data honesty

Travel inventory, prices, travellers, bookings, payments and disruptions are synthetic (`dataLabel: synthetic`). Live AI reasoning is real (Gemini) in the three enabled workflows, and every output's provenance (`live-llm`, `deterministic-rule`, `fallback-simulation`, `simulation`, `human`) is shown in the UI and trace.
