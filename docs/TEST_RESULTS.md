# Group Trip Orchestrator — Test & Verification Results

## 1. Automated Test Suite Summary (`npm test`)

Executed after final implementation and UI layout edits (`node scripts/run-all-tests.js`):

- **Total Test Suites Executed**: 17
- **Suites Passed**: 17
- **Suites Failed**: 0

| Suite | Scope | Mode / Fixtures | Result |
|---|---|---|---|
| `scratch/test-agentic-governance-suite.mjs` | Scenarios 1–15 (date synthesis, Rule 1 majority override, Rule 3 cap violation, Decision Rights payment consent, Rule 5 flight-before-hotel dependency, 72h lock, Rule 4 refund threshold, Kill Switch, invalid/hallucinated LLM output, API timeout/rate-limit fallback, Agent Trace, Approval Invalidation, HTTP 403/409 server-side bypass rejection, dynamic scoring, 5-friend demo & monitoring N/A) | Mocked LLM fixtures (`[MOCK_LLM_FIXTURE]`) + live HTTP loopback server | **29 passed, 0 failed** |
| `scratch/test-live-llm-workflows.mjs` | Live inference for Workflow A1, Workflow A2 (different dates from different inputs), Workflow B (budget escalation), Workflow C (disruption recovery) | **Live Gemini API** (`gemini-3.5-flash-lite`) via `handleAgentRequest` | **10 passed, 0 failed** |
| `scratch/test-calendar-macro-gating.js` | Seasonal consensus, 31-day calendar dropdown, macro day swapping & stage gating | Deterministic state | **20 passed, 0 failed** |
| `scratch/test-chat-activities-cuisines.js` | Chat activity & cuisine commands, preview gating | Deterministic state + DOM | **25 passed, 0 failed** |
| `scratch/test-cuisines-and-live-votes.js` | Cuisine geographic routing & live voting tallies | Deterministic state | **49 passed, 0 failed** |
| `scratch/test-dom-rendering.js` | All workspace stages & preview canvases (no `undefined`) | DOM rendering | **20 passed, 0 failed** |
| `scratch/test-end-to-end-booking-flow.js` | Cuisines, Group Wallet, multimodal transit, Rule 5 flight-before-hotel block, hotels, cabs, activities, repository | Deterministic state | **54 passed, 0 failed** |
| `scratch/test-enhancements-round3.js` | Split pane resizing, sequential step locking, cuisine itinerary integration | Deterministic state | **Passed (exit 0)** |
| `scratch/test-full-agentic-journey.js` | Full 9-step agentic journey with individual Group Wallet consent & approval invalidation | Deterministic state | **32 passed, 0 failed** |
| `scratch/test-grantex-booking.js` | Group Wallet `gw_sim_*` delegation, per-member authorization & booking ledger | Deterministic state | **Passed (exit 0)** |
| `scratch/test-macro-chat-swap.js` | Natural-language day swap parsing & itinerary sync | Deterministic state | **Passed (exit 0)** |
| `scratch/test-mobile-first-design.js` | Mobile-first CSS rules & responsive DOM rendering | DOM + CSS inspection | **25 passed, 0 failed** |
| `scratch/test-mobile-responsiveness.js` | Desktop vs Mobile frame switching & zero `undefined` | DOM rendering | **39 passed, 0 failed** |
| `scratch/test-postbooking-suite.js` | Group Locker repository, cancellation simulator, Rule 4 Operations approval gate, disruption replanning | Deterministic state | **38 passed, 0 failed** |
| `scratch/test-render-macro-cards.js` | Macro day cards HTML & swap controls | DOM rendering | **Passed (exit 0)** |
| `scratch/test-sequential-intel-calendar.mjs` | Sequential chat streaming, destination switch, calendar overlap | Deterministic state + DOM | **8 passed, 0 failed** |
| `scratch/test-state.js` | Split pane, cuisine slotting, hotel options & flight selection | Deterministic state | **Passed (exit 0)** |

## 2. Live LLM Inference Verification

- **Provider & Model**: Google Gemini (`gemini-3.5-flash-lite`) via `POST /agent` / `handleAgentRequest`.
- **Verified Live**:
  - **Workflow A (Date Synthesis)**: Two distinct calendar/constraint inputs produced distinct, Ajv-validated and policy-validated date ranges (`2026-10-16..2026-10-19` with `fl-del-indigo-best` vs `2026-10-22..2026-10-25` with `fl-goa-morning`).
  - **Workflow B (Budget Escalation)**: Generated personalized escalation message for Rohan Varma preserving exact `₹1,800` integer overrun and `canAutoApprove: false`.
  - **Workflow C (Disruption Recovery)**: Generated Ajv-validated recovery recommendation constrained strictly to supplied `recoveryOptions` IDs.
- **Note**: Automated mocked-fixture tests (`test-agentic-governance-suite.mjs`) are strictly separated from live LLM tests (`test-live-llm-workflows.mjs`).

## 3. Browser UI Verification (`http://localhost:8089/index.html`)

Verified end-to-end in headless/webview browser against the running Node server (`LLM_PROVIDER=gemini`, `LLM_MODEL=gemini-3.5-flash-lite`):
- Landing page title, `#gto-transparency-banner`, and `#gto-mode-indicator` (`Live LLM Mode (gemini / gemini-3.5-flash-lite)`) rendered cleanly with zero legacy corporate branding.
- Clicking `#btn-init-5friend-demo` initialized the 5-member workspace (`Kabir`, `Priya`, `Rohan`, `Tanya`, `Aditi`).
- `#gto-72h-countdown-badge` (`72h Lock`) and `#btn-ws-kill-switch` (`Pause Autonomous Execution`) rendered visibly.
- `#tab-preview-governance` rendered Emergency Kill Switch card, 72-Hour Plan Lock, 4 Governance & Monitoring Thresholds (showing `N/A` when denominator is 0), Live Agent Activity Trace (4 initial events), and Append-Only Audit Trail table.
- `#tab-preview-intel` rendered Dynamic Multi-Factor Destination Scoring with 4 interactive weight sliders and ranked destination cards (with Rule 1 hard-constraint block on Kashmir).
- **0 uncaught console errors** and **0 failed network requests (0 404s)** across all 50 loaded resources.
