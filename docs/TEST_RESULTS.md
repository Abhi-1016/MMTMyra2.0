# Group Trip Orchestrator — Test & Verification Results

## 1. Automated Unified Test Suite (`node scripts/run-all-tests.js`)

Executed across the resolved merge branch (`feature/agentic-orchestrator-upgrade` merged with `origin/main`):

- **Total Test Suites Executed**: 20
- **Suites Passed**: 20
- **Suites Failed**: 0

| Suite | Scope | Mode / Fixtures | Observed Result |
|---|---|---|---|
| `scratch/test-agentic-governance-suite.mjs` | Scenarios 1–15 (date synthesis, Rule 1 override, Rule 3 cap, Decision Rights, Rule 5 flight-first gate, 72h lock, Rule 4 refund threshold, Kill Switch, invalid/hallucinated LLM rejection, timeout fallback, Trace, Approval Invalidation, HTTP 403/409 bypass rejection, dynamic scoring, 5-friend demo & `N/A` monitoring) | Mocked LLM fixtures (`[MOCK_LLM_FIXTURE]`) + live HTTP server | **29 passed, 0 failed** |
| `scratch/test-agentic-live-llm.mjs` | Live Gemini Scenarios A, B, C (`GovernanceEngine` + `Orchestrator` + JSON/semantic retry & fallback verification + cap immutability) | **Live Gemini API** (`gemini-3.5-flash-lite`) via `server/llm-provider.js` | **3 LLM calls, 0 failed** |
| `scratch/test-live-llm-workflows.mjs` | Live Gemini inference for Workflow A1, Workflow A2 (different dates for different inputs), Workflow B (budget escalation), Workflow C (disruption recovery) | **Live Gemini API** (`gemini-3.5-flash-lite`) via `backend/agent-handler.js` | **10 passed, 0 failed** |
| `scratch/test-backend-http.mjs` | Authoritative `server/app.js` HTTP security & governance API (`401`, `403`, `409`, `400`, `413`, `429`, static file blocking, hash-chained audit, persistence, trace filters) | Live Node HTTP loopback + fixture LLM | **24 passed, 0 failed** |
| `scratch/test-governance.mjs` | 15 governance engine scenarios (`GovernanceEngine`, integer paise, HMAC signing, Rule 1–6) | Deterministic + fixture LLM | **Passed (exit 0)** |
| `scratch/test-wallet-booking.js` | Group Wallet `gw_sim_*` per-member Decision Rights delegation, booking ledger, flight-first skip behavior | Deterministic state | **Passed (exit 0)** |
| `scratch/test-calendar-macro-gating.js` | Seasonal consensus, 31-day calendar dropdown, macro day swapping & stage gating | Deterministic state | **20 passed, 0 failed** |
| `scratch/test-chat-activities-cuisines.js` | Chat activity & cuisine commands, preview gating | Deterministic state + DOM | **25 passed, 0 failed** |
| `scratch/test-cuisines-and-live-votes.js` | Cuisine geographic routing & live voting tallies | Deterministic state | **49 passed, 0 failed** |
| `scratch/test-dom-rendering.js` | All workspace stages & preview canvases (zero `undefined`) | DOM rendering | **20 passed, 0 failed** |
| `scratch/test-end-to-end-booking-flow.js` | Cuisines, Group Wallet, multimodal transit, Rule 5 flight-before-hotel block, hotels, cabs, activities, repository | Deterministic state | **Passed (exit 0)** |
| `scratch/test-enhancements-round3.js` | Split pane resizing, sequential step locking, cuisine itinerary integration | Deterministic state | **Passed (exit 0)** |
| `scratch/test-full-agentic-journey.js` | Full 9-step journey with individual Group Wallet consent & approval invalidation | Deterministic state | **Passed (exit 0)** |
| `scratch/test-macro-chat-swap.js` | Natural-language day swap parsing & itinerary sync | Deterministic state | **Passed (exit 0)** |
| `scratch/test-mobile-first-design.js` | Mobile-first CSS rules & responsive DOM rendering | DOM + CSS inspection | **25 passed, 0 failed** |
| `scratch/test-mobile-responsiveness.js` | Desktop vs Mobile frame switching & zero `undefined` | DOM rendering | **39 passed, 0 failed** |
| `scratch/test-postbooking-suite.js` | Group Locker, cancellation simulator, Rule 4 Operations refund gate, disruption replanning | Deterministic state | **Passed (exit 0)** |
| `scratch/test-render-macro-cards.js` | Macro day cards HTML & swap controls | DOM rendering | **Passed (exit 0)** |
| `scratch/test-sequential-intel-calendar.mjs` | Sequential chat streaming, destination switch, calendar overlap | Deterministic state + DOM | **8 passed, 0 failed** |
| `scratch/test-state.js` | Split pane, cuisine slotting, hotel options & flight selection | Deterministic state | **Passed (exit 0)** |

## 2. Live LLM Inference Verification

- **Provider & Model**: Google Gemini (`gemini-3.5-flash-lite`) tested live via both `server/llm-provider.js` (`test-agentic-live-llm.mjs`) and `backend/agent-handler.js` (`test-live-llm-workflows.mjs`).
- Mocked-fixture tests (`test-agentic-governance-suite.mjs`, `test-governance.mjs`, `test-backend-http.mjs`) remain strictly separated and clearly labelled.
