# Governance

## Decision rights (who may decide what)

| Decision | Proposer | Verifier | Approver | Executor |
|---|---|---|---|---|
| Preference interpretation | Preference Agent | Rule engine | The traveller themself | Engine |
| Destination shortlist | Consensus Agent (dynamic scoring) | Hard-feasibility filter | Group vote, closed by Trip Admin; majority cannot pick a hard-infeasible option | Engine |
| Travel dates | Scheduler Agent (live LLM) | Schema + semantic date/flight/constraint rules | Trip Admin | Engine |
| Individual budget breach | Rule engine (detects); Payment Agent (LLM writes message only) | Deterministic figures | Affected traveller only | Engine |
| Payment share | Payment Agent (computes) | Plan-version + amount match, HMAC signature | Each traveller for their own share | Booking Agent debits ≤ approved amount |
| Booking | — | Dependencies, consents, kill switch, open escalations | Trip Admin instructs | Booking Agent |
| Disruption recovery | Support Agent (live LLM) | Option must exist in supplied list | Trip Admin; plus Operations above ₹5,000 | Engine |
| Refund / post-lock change | Traveller / admin | Threshold rule | Trip Admin ≤ ₹5,000; Operations > ₹5,000 | Engine |
| Pause / resume autonomy | — | Role check | Trip Admin or Operations | Engine |

## Deterministic rules (`js/agentic/policy.js`, `rule-engine.js`)

1. **Hard constraints override majority votes** — hard-infeasible destinations score 0 and cannot win; flights violating a traveller's departure constraint are rejected.
2. **72-hour planning window** — persistent countdown; after lock, plan changes become governed amendments (admin + operations).
3. **Individual spending caps** — breaches are detected deterministically, the activity is held, and only the affected traveller can approve.
4. **Financial threshold** — refunds/changes above ₹5,000 require Operations.
5. **Booking dependencies** — flight → hotel → cab/activities.
6. **Structured output** — LLM output must parse, match schema (no extra fields), and pass semantic checks against current state; hallucinated flights, dates outside availability, wrong durations or unknown option ids are rejected.
7. **Plan versioning** — any material change increments the plan version and invalidates earlier payment consents; execution must match the approved version; stale client versions get HTTP 409.
8. **No impersonation** — agents are not actors; the admin cannot consent for another traveller; consent signatures are HMAC-verified server-side.

## Proposal lifecycle

`PROPOSED → VALIDATION_PENDING → (VALIDATION_FAILED | AWAITING_APPROVAL | ESCALATED) → (APPROVED | REJECTED | CANCELLED) → EXECUTED`

A newer proposal of the same type and subject supersedes (cancels) older open ones.

## Kill switch

`Pause Autonomous Execution` (Trip Admin or Operations) blocks all agent workflows, bookings, payments and itinerary changes on the server. Monitoring, trace and audit remain readable. Resuming requires an authorised human and is audited (`KILL_SWITCH_ACTIVATED` / `KILL_SWITCH_DEACTIVATED`).

## Transparency

- Persistent banner: “Academic proof of concept — simulated travel inventory, bookings and payments. Live AI reasoning is used in enabled agent workflows. No real financial transactions are executed.”
- Fallback banner: “Simulation Mode — Live LLM inference unavailable.”
- Every proposal and trace row shows its source; no chain-of-thought is requested, stored or displayed.

## Audit

Append-only, SHA-256 hash-chained events (each entry stores `prevHash`), mirrored to `logs/audit.jsonl`. Event types include: `PROPOSAL_CREATED`, `PROPOSAL_APPROVAL_RECORDED`, `PROPOSAL_REJECTED`, `LLM_RESPONSE`, `LLM_FAILURE`, `AUTHORIZATION_DENIED`, `STALE_STATE_REJECTED`, `PAYMENT_SHARE_APPROVED`, `PLAN_VERSION_INCREMENTED`, `BOOKING_EXECUTED`, `BOOKING_SKIPPED`, `REFUND_EXECUTED`, `DISRUPTION_DETECTED`, `KILL_SWITCH_ACTIVATED`, `KILL_SWITCH_DEACTIVATED`, `VOTE_CAST`, `VOTE_CLOSED`, `SPENDING_CAP_SET`, `INVITATION_RESPONSE`, `DEMO_CLOCK_ADVANCED`, `DEMO_RESET`, `COMMAND_ERROR`, `SERVER_ERROR`. Export with `npm run export-logs`.

## Monitoring (computed live from state)

| Metric | Definition | Alarm |
|---|---|---|
| Audit error rate | error events ÷ all audit events | Critical > 1% |
| Human approval rate | approvals ÷ (approvals + rejections) | Critical < 80% |
| Invitation acceptance | accepted ÷ invited | Critical < 40% |
| Payment failure rate | failed debits ÷ attempts | Critical > 10% |

Warning bands sit 20% (max metrics) / 10% (min metrics) inside the threshold; fewer than 5 observations shows **Insufficient data**.

## Organisational reading (MAAO)

- **Redistributed decision rights:** agents hold proposal and execution rights; humans keep approval rights that touch their own money or the group's plan.
- **Ontological reversal:** the system, not a human coordinator, initiates work (scheduling, escalation, recovery) and asks humans for bounded decisions.
- **Delegated financial authority:** the Booking Agent can spend only what each traveller signed for, for the exact plan version, and only while autonomy is not paused.
