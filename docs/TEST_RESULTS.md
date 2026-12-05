# Test Results

Run on 2026-12-05 with Node 24 (`npm test`) and Google Gemini `gemini-3.5-flash-lite` (`npm run test:live`). Re-run any time; nothing below is hand-edited apart from this header.

## Summary

| Suite | Result |
|---|---|
| Governance scenarios 1–15 (`scratch/test-governance.mjs`) | 63 / 63 checks passed |
| Backend HTTP (`scratch/test-backend-http.mjs`) | 24 / 24 checks passed |
| Existing journey suites (15 files) | all pass |
| `npm test` overall | 17 / 17 suites passed |
| Live LLM (`scratch/test-agentic-live-llm.mjs`) | 4 / 4 checks passed on the recorded run |

Three legacy suites failed on `main` before this work (`test-state.js`, `test-enhancements-round3.js`, `test-render-macro-cards.js`). They asserted removed state fields / old labels; the assertions were updated and `toggleHotelSelection` now initialises its array.

**Live-LLM note:** live outputs are non-deterministic. On one earlier run Scenario B was rejected by validation and replaced by a labelled `fallback-simulation` proposal (the guardrail working as designed); the recorded run below passed validation first time. During browser testing Gemini also returned HTTP 503 once; this now triggers one retry before fallback.

## `npm test`

```text

PASS  test-backend-http.mjs  (146 ms)
PASS  test-calendar-macro-gating.js  (55 ms)
PASS  test-chat-activities-cuisines.js  (3674 ms)
PASS  test-cuisines-and-live-votes.js  (65 ms)
PASS  test-dom-rendering.js  (97 ms)
PASS  test-end-to-end-booking-flow.js  (59 ms)
PASS  test-enhancements-round3.js  (51 ms)
PASS  test-full-agentic-journey.js  (54 ms)
PASS  test-governance.mjs  (97 ms)
PASS  test-macro-chat-swap.js  (1859 ms)
PASS  test-mobile-first-design.js  (64 ms)
PASS  test-mobile-responsiveness.js  (81 ms)
PASS  test-postbooking-suite.js  (60 ms)
PASS  test-render-macro-cards.js  (56 ms)
PASS  test-sequential-intel-calendar.mjs  (68 ms)
PASS  test-state.js  (52 ms)
PASS  test-wallet-booking.js  (79 ms)

17/17 suites passed
```

## Governance scenarios (1–15)

```text
1. Dynamic date synthesis
✓ [1.1] Different traveller inputs produce different windows
✓ [1.2] Window lies within every traveller's availability
✓ [1.3] No feasible window → unresolved conflict, no fabricated proposal
✓ [1.4] Valid LLM output accepted with live-llm provenance
2. Hard constraint overrides majority
✓ [2.1] Hard-infeasible option scores 0 even if preferred
✓ [2.2] Majority winner cannot be a hard-infeasible destination
✓ [2.3] Flight violating Rohan's hard constraint is rejected regardless of admin
3. Individual budget violation (Aditi)
✓ [3.1] Cap breach detected deterministically
✓ [3.2] Exact traveller, activity and increment identified
✓ [3.3] Activity held (not added) pending decision
✓ [3.4] LLM wrote message only; cap unchanged
✓ [3.5] Admin cannot approve another traveller's budget escalation
✓ [3.6] LLM recommending unknown alternative is rejected → fallback message
4. Human payment approval
✓ [4.1] Admin cannot approve another traveller's payment
✓ [4.2] Consent for a different amount is rejected
✓ [4.3] Traveller approves own share with signature
✓ [4.4] Majority/admin cannot bypass missing individual consents
5. Booking dependencies
✓ [5.1] Hotel before flight is blocked
✓ [5.2] Flight then hotel succeeds
✓ [5.3] Member cannot instruct the Booking Agent
6. 72-hour lock
✓ [6.1] Lock open at start with ~72h remaining
✓ [6.2] Lock engaged after 72h
✓ [6.3] Post-lock change becomes governed amendment (admin + operations)
✓ [6.4] Only admin can advance demo clock
7. Financial threshold
✓ [7.1] Refund ≤ ₹5,000 needs Trip Admin only
✓ [7.2] Refund > ₹5,000 requires Operations
✓ [7.3] Admin cannot satisfy the Operations requirement
✓ [7.4] Operations approves above-threshold refund
8. Kill switch
✓ [8.1] Member cannot toggle kill switch
✓ [8.2] Bookings blocked while paused
✓ [8.3] Agent workflows blocked while paused
✓ [8.4] Read-only monitoring still available
✓ [8.5] Resume by authorised human re-enables booking
✓ [8.6] Kill-switch changes audited
9. Invalid LLM output
✓ [9.1] Malformed JSON then hallucinated flight → retried then fallback
✓ [9.2] Fallback proposal uses a real catalog flight
✓ [9.3] Dates outside availability rejected by rule engine
✓ [9.4] Schema violation (unexpected field) rejected
10. API failure
✓ [10.1] Timeout → labelled fallback proposal still requires approval
✓ [10.2] Failure audited with outcome=error
✓ [10.4] Transient HTTP 503 retried once, then live result accepted
✓ [10.5] Fallback justification states the real failure reason
✓ [10.3] Rate limit → fallback
11. Agent trace provenance
✓ [11.1] Trace distinguishes live-llm, rule and human sources
✓ [11.2] Every trace event exposes required fields
✓ [11.3] Correlation ID links LLM call to proposal
✓ [11.4] Audit log is hash-chained
12. Approval invalidation
✓ [12.1] All consents valid before change
✓ [12.2] Material change increments plan version
✓ [12.3] Earlier payment consents become stale
✓ [12.4] Booking blocked until re-consent
13. Authorization bypass
✓ [13.1] Member cannot approve dates
✓ [13.2] Unknown actor rejected
✓ [13.3] Agent identity cannot approve (no impersonation)
✓ [13.4] Traveller cannot change another traveller's activities
✓ [13.5] Stale proposal version rejected
✓ [13.6] Forged payment signature not accepted
14. Dynamic scoring
✓ [14.1] Scores change when traveller inputs change
✓ [14.2] Factors normalised to 0..1
✓ [14.3] Synthetic factors flagged
✓ [14.4] Missing values handled (no NaN)
15. Existing functionality preserved (see legacy suites in run-all-tests)
✓ [15.1] Legacy date synthesis derived from member selections (no hardcoded flight)
✓ [15.2] Legacy journey still advances to macro itinerary
Governance suite: 63 passed, 0 failed
```

## Backend HTTP

```text
✓ GET /api/health reports live mode without secrets
✓ GET /api/state returns travellers, agents, policy
✓ POST /agent without X-Actor-Id → 401
✓ POST /agent unknown agent/task → 400
✓ POST /agent scheduler → validated live-llm proposal awaiting approval
✓ Member approving dates via API → 403
✓ Admin approving another traveller's payment via API rejected
✓ Stale plan version → 409
✓ Invalid command type → 400
✓ Malformed JSON body → 400
✓ Body > 64 KiB → 413
✓ GET /api/trace?filter=llm returns only LLM events
✓ GET /api/audit returns append-only chained events
✓ GET /api/monitoring returns 4 metrics with status
✓ Static server blocks /.env
✓ Static server blocks /data/runtime/state.json
✓ Static server blocks /logs/audit.jsonl
✓ Static server blocks /.git/config
✓ Static server blocks /server/app.js
✓ Static server blocks /../../etc/passwd
✓ Static index.html served
✓ State persisted to disk
✓ Agent interactions logged with prompt version, no secrets
✓ Rate limit → 429
Backend HTTP suite: 24 passed, 0 failed
```

## Live LLM (Gemini)

```text
Provider: gemini / gemini-3.5-flash-lite
Scenario A (default availability): live-llm 2026-10-16 → 2026-10-18 fl-del-indigo-best
  ✓ A: live proposal passed schema + semantic validation 
Scenario B (Priya restricted to 18–21 Oct): live-llm 2026-10-18 → 2026-10-20
  ✓ B: output adapts to changed traveller inputs 
Scenario C (Aditi budget escalation): live-llm - Hi Aditi Rao, your planned 'Shnongpdeng River Kayaking & Snorkeling' on day 3 brings your projected spend to ₹25,900, exceeding your ₹25,000 cap by ₹900 (current share ₹24,100, activity cost ₹1,800). To stay within budget, you may wish to consider the alternative below.
  ✓ C: deterministic escalation + live personalised message 
  ✓ C: cap not raised by LLM 
  [log] Scheduler Agent attempt 0: passed
  [log] Scheduler Agent attempt 0: passed
  [log] Payment Agent attempt 0: passed

LLM calls: 3; failed checks: 0
```
