# Governance, Decision Rights & Deterministic Guardrails

## 1. Human-in-the-Loop Decision Rights Matrix

| Decision | Agent Responsibility | Human Decision Authority | Enforcement Mechanism |
|---|---|---|---|
| Preference interpretation | Preference Agent | Individual traveller confirms inputs | Profile & constraint confirmation |
| Destination shortlist | Consensus Agent | Group votes | `validateRule1HardConstraints` + dynamic scoring |
| Travel date selection | Scheduler Agent | Group Admin approves dates | `approveFinalTravelDates()` + `approvals.dates` |
| Individual payment allocation | Payment Agent | **Each traveller approves their own share** | `depositMemberGrantexContribution` & `/api/governance/approve` reject cross-member approvals (HTTP 403) |
| Routine simulated booking | Booking Agent | Scoped execution after required approvals | `executeAgentic*Booking()` + `/api/governance/execute` check `proposalVersion` & Rules 1–5 |
| Disruption recovery | Support Agent | Authorized human approves material exceptions | `approveGroupDisruptionReplan()` gate |
| Changes & refunds above threshold | Support & Payment Agents | Operations approval | `validateRule4FinancialThreshold` blocks refunds > ₹5,000 without Operations role |

## 2. Centralized Policy Thresholds (`js/governance/policy-config.js`)

- **72-Hour Planning Window**: `72 hours` (`259,200,000 ms`) from `planStartTimestamp` (persisted in `localStorage` and server state).
- **Incremental Spend Approval Threshold**: `₹2,500` (`financialApprovalThresholdInr`).
- **Refund / Material Change Operations Threshold**: `₹5,000` (`refundApprovalThresholdInr`).
- **Automated Price Tolerance Cap**: `₹1,500` (`priceToleranceCapInr`).

## 3. Six Mandatory Deterministic Rules (`js/governance/policy-engine.js`)

1. **Rule 1 — Hard Constraints Override Majority Voting**: `validateRule1HardConstraints` blocks any flight, destination, or option that violates any member's hard budget limit, schedule window (e.g., no flight before 12:00 PM), dietary requirement, or continuous hike limit — regardless of majority vote count.
2. **Rule 2 — 72-Hour Plan Lock**: `evaluatePlanLockStatus` & `validateRule2PlanLock` compute remaining time from `planStartTimestamp`. Upon expiry with incomplete approvals, status becomes `LOCKED_WITH_UNRESOLVED_APPROVALS` (never auto-approved) and mutating actions are blocked.
3. **Rule 3 — Individual Spending Cap**: `validateRule3IndividualSpendingCap` uses integer INR (`toIntegerInr`) to verify existing committed spend + proposed incremental spend against every traveller's individual `hardLimit`, even if the group total appears affordable.
4. **Rule 4 — Financial Approval Threshold**: `validateRule4FinancialThreshold` escalates refunds above `₹5,000` for explicit Operations approval (`approveRefundAboveThreshold`).
5. **Rule 5 — Booking Dependency**: `validateRule5BookingDependency` strictly blocks accommodation (`hotel`) booking unless `isFlightBooked === true` (and verified server-side in `governanceStore.executeGuardedAction`, returning HTTP 409 on violation).
6. **Rule 6 — Structured Output Validation**: Every `/agent` LLM response is parsed, schema-validated via **Ajv** (`backend/validator.js`), semantically verified against current state & catalog IDs (rejecting hallucinated flight IDs or altered INR amounts), and replaced with a clearly labelled deterministic fallback if invalid or unavailable.

## 4. Approval Invalidation & Emergency Kill Switch

- **Proposal Version Invalidation**: Any material itinerary or transit change calls `bumpProposalVersion()`, incrementing `proposalVersion` and invalidating outdated payment approvals until each traveller re-approves.
- **Emergency Kill Switch**: `toggleKillSwitch(true)` (restricted to Trip Admin / Operations) blocks autonomous bookings, payment commitments, itinerary edits, and pending executions across both client store and `/api/governance/execute` (HTTP 423), while keeping monitoring and audit logs accessible.

## 5. Governance & Monitoring Framework (`getMonitoringMetrics`)

| Metric | Alert Threshold | Numerator | Denominator |
|---|---|---|---|
| **Audit Error Rate** | Above 1% | Blocked/failed/policy-error audit events | Total audit events |
| **Approval Rate** | Below 80% | Human approvals granted | Total approvals requested |
| **Invitation Acceptance Rate** | Below 40% | Travellers joined | Invitations sent |
| **Payment Failure Rate** | Above 10% | Blocked/failed payment execution attempts | Total payment execution attempts |

When a denominator is zero, the UI explicitly displays `N/A (Insufficient data)` rather than fabricating healthy metrics.
