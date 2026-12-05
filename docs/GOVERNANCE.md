# Governance, Policy Guardrails & Decision Rights

All governance thresholds are centralized in [js/governance/policy-config.js](../js/governance/policy-config.js) and [js/agentic/policy.js](../js/agentic/policy.js), and enforced deterministically in [js/governance/policy-engine.js](../js/governance/policy-engine.js), [js/agentic/rule-engine.js](../js/agentic/rule-engine.js), [server/app.js](../server/app.js), and [backend/governance-store.js](../backend/governance-store.js).

## 1. Decision Rights Matrix

| Decision Area | Preparing / Advising Agent | Binding Human Authority | Disallowed Shortcut |
|---|---|---|---|
| Availability & hard constraints | Preference Agent | Individual Traveller | Admin cannot fabricate another traveller's constraints |
| Destination & flight shortlist | Consensus Agent | Group Vote + Rule 1 Hard Gate | Majority vote cannot override a member's hard constraint |
| Travel dates lock | Scheduler Agent (LLM) | Trip Admin (`Kabir Roy`) | LLM cannot lock dates or invent non-catalog flights |
| Individual spending cap increase | Payment Agent (LLM) | Affected Individual Traveller | Group Admin or agent cannot auto-approve or raise caps |
| Group Wallet share authorization | Payment Agent | Individual Owner (`actorId === memberId`) | Admin/server returns `HTTP 403` on proxy approvals |
| Additional spend / refund > ₹5,000 | Payment / Support Agent | **Operations** role | Self-approval or Admin-only approval blocked (Rule 4) |
| Flight/Hotel/Cab/Activity booking | Booking Agent | Validated current-version Group Consents | Hotel blocked before flight (Rule 5); Kill Switch blocks (`HTTP 403`/`409`) |
| Material disruption recovery | Support Agent (LLM) | Trip Admin (+ Operations above ₹5,000) | Automated silent replanning without approval |

## 2. Deterministic Policy Rules (Rules 1–6)

1. **Rule 1 — Hard Constraints Override Majority Vote**: Any destination exceeding member budget caps, violating strict dietary needs, or flight departing before a traveller's hard constraint (e.g., Rohan's 11:30 AM demo call -> < 12:00 PM departures blocked) is rejected regardless of majority preference.
2. **Rule 2 — 72-Hour Plan Lock Countdown**: Group plans must finalize approvals within **72 hours** (`259,200,000 ms`) of start timestamp (`gto_plan_start_ts`). Expiry freezes automated itinerary mutations unless explicitly amended through governed controls.
3. **Rule 3 — Individual Spending Cap Enforcement**: Cumulative committed spend + incremental activity/hotel cost is verified using integer INR / integer paise arithmetic against each member's `hardLimit`. Overruns block automatic addition and trigger **Workflow B**.
4. **Rule 4 — Operations Approval Threshold (`₹5,000`)**: Any single additional expenditure, change, or refund strictly above `₹5,000` requires explicit **Operations** approval (`approveRefundAboveThreshold` / `user-ops` persona).
5. **Rule 5 — Booking Dependency Enforcement (`flight -> hotel -> cab/activities`)**: Accommodation booking is blocked (`RULE_5_BOOKING_DEPENDENCY` / `HTTP 409`) unless inter-city flights have been booked first.
6. **Rule 6 — JSON Schema & State Validation**: Every LLM JSON output must satisfy strict schema constraints (`Ajv` + semantic state checks: existing dates, catalog IDs, integer currency preservation, `canAutoApprove: false`). Invalid outputs retry once and otherwise trigger a clearly labelled deterministic fallback (`fallback-simulation`).

## 3. Approval Invalidation & Authoritative Server Controls

- Every material plan modification (`budget update`, `transit mode switch`, `activity change`, `cap change`) increments `proposalVersion` / `planVersion` (`bumpProposalVersion`).
- Prior individual Group Wallet payment approvals are tied to their signed `proposalVersion` and HMAC token; mismatched versions fail execution (`STALE_APPROVAL_INVALIDATED` / `HTTP 409`) until members re-confirm.
- The **Emergency Kill Switch** (`#gov-kill-btn`, `#btn-ws-kill-switch`, `#btn-console-kill-switch`) immediately blocks all mutations and simulated bookings server-side and client-side while leaving audit logs and monitoring metrics read-only accessible.

## 4. Monitoring Thresholds

| Metric | Alarm Condition | Zero-Denominator Handling |
|---|---|---|
| Audit Error Rate | Alert if `> 1%` | Displays `N/A (Insufficient data)` |
| Approval Rate | Alert if `< 80%` | Displays `N/A (Insufficient data)` |
| Invitation Acceptance Rate | Alert if `< 40%` | Displays `N/A (Insufficient data)` |
| Payment Failure Rate | Alert if `> 10%` | Displays `N/A (Insufficient data)` |
