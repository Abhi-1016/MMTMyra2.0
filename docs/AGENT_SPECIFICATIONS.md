# Seven-Agent Specifications

This document specifies each agent's inputs, outputs, responsibilities, available tools, decision rights, escalation conditions, shared-state interactions, and execution mode (Live LLM vs Deterministic Rule).

## Summary Matrix

| Agent | Execution Mode | Primary Human Authority |
|---|---|---|
| **Orchestrator** | Deterministic Coordinator | Coordinates workflow; obeys Admin & Policy Gates |
| **Preference Agent** | Hybrid (Deterministic + Optional LLM) | Individual traveller confirms their inputs |
| **Consensus Agent** | Deterministic Multi-Factor Engine | Group votes; Admin locks shortlist |
| **Scheduler Agent** | **Live LLM (Workflow A)** + Rule Validator | Group Admin approves travel dates |
| **Payment Agent** | Integer Ledger + **Live LLM (Workflow B)** | Each traveller approves their own share |
| **Booking Agent** | Deterministic Guarded Executor | Executes within delegated authority post-approvals |
| **Support Agent** | Deterministic Policy + **Live LLM (Workflow C)** | Authorized human / Operations approves exceptions |

---

## 1. Orchestrator (`js/agents/orchestrator.js`)
- **Inputs**: User actions, shared trip state, specialized agent proposals, policy validation results, human approval records.
- **Outputs**: Next-agent dispatch, conflict resolution directives, escalation notices, `agentTrace` entries, `auditLog` entries.
- **Responsibilities**: Coordinates the six specialized agents, maintains `proposalVersion`, manages workflow dependencies, and halts execution on policy blocks or kill-switch activation.
- **Tools**: `dispatchAgent`, `validatePolicy`, `recordTrace`, `appendAuditLog`, `probeBackendHealth`.
- **Decision Rights**: Proposes transitions only; cannot override Rule Engine blocks or human gates.
- **Escalation Conditions**: Kill switch active, 72-hour lock expired with pending approvals, or validation failure.

## 2. Preference Agent (`js/agents/agent-specs.js`, `orchestrator.runPreferenceAgent`)
- **Inputs**: Traveller profiles, natural-language chat inputs, 3-tier budgets (`prefBudget`, `flexBudget`, `hardLimit`), dietary & mobility tags.
- **Outputs**: Structured hard constraints vs soft preferences, individual spending caps.
- **Tools**: `parseNaturalLanguagePreferences`, `extractHardConstraints`, `validatePrivacyConsent`.
- **Decision Rights**: Recommends structured constraint summaries; individual traveller confirms their inputs.
- **Escalation Conditions**: Conflicting hard constraints across group members.

## 3. Consensus Agent (`js/agents/scoring.js`, `js/components/scoring-engine.js`)
- **Inputs**: Traveller profiles, `scoringWeights`, `memberDateSelections`, destination/seasonal catalogs, group votes.
- **Outputs**: Feasibility gate (`feasible` / `hardBlockers`), dynamic normalized scores (0–100), explainable breakdown.
- **Tools**: `evaluateDestinationFeasibility`, `computeDynamicDestinationScores`, `tallyVotes`.
- **Decision Rights**: Generates feasible shortlists; group votes, and Rule 1 ensures majority votes never override hard constraints.
- **Escalation Conditions**: Majority vote violates an individual hard constraint, or zero feasible options remain.

## 4. Scheduler Agent (`POST /agent` `taskType: "date_synthesis"`)
- **Inputs**: `memberDateSelections`, traveller `hardConstraints`, desired trip duration, `flightOptions` dataset, strictest individual budget cap.
- **Outputs**: Strict JSON matching `DATE_SYNTHESIS_OUTPUT_SCHEMA` (`proposedStartDate`, `proposedEndDate`, `tripDurationDays`, `recommendedFlightId`, `feasibleAlternativeDates`, `conflictsIdentified`, `affectedTravellers`, `tradeOffs`, `justification`, `requiredApprovals`, `hasUnresolvedConflict`).
- **Tools**: `analyzeCalendarOverlap`, `lookupAvailableFlights`, `synthesizeDatesLLM`, `replanItinerary`.
- **Decision Rights**: Proposes travel dates and flights grounded strictly in the supplied dataset; **Group Admin** must approve final dates.
- **Escalation Conditions**: Fewer than 3 contiguous overlapping days (`hasUnresolvedConflict: true`), no constraint-safe flight, or invalid LLM output.

## 5. Payment Agent (`POST /agent` `taskType: "budget_escalation"`)
- **Inputs**: Group Wallet accounts, individual `hardLimit` caps, integer INR commitments, proposed incremental spend, verified catalog alternatives.
- **Outputs**: Exact integer INR overrun report, LLM-generated personalized escalation message (`BUDGET_ESCALATION_OUTPUT_SCHEMA` with `canAutoApprove: false`), verified alternatives.
- **Tools**: `computeIntegerSplit`, `checkSpendingCaps`, `retrieveCheaperAlternatives`, `generateEscalationLLM`.
- **Decision Rights**: Calculates splits and escalates caps; **each traveller must approve their own share** (Admin cannot approve on another traveller's behalf).
- **Escalation Conditions**: Any individual cap breach (even when total group budget fits), spend > ₹2,500 threshold, or refund > ₹5,000 threshold.

## 6. Booking Agent (`js/mmt-state.js` & `backend/governance-store.js`)
- **Inputs**: Approved itinerary, non-stale per-member approval records matching `proposalVersion`, Group Wallet balances, kill-switch & 72h lock state.
- **Outputs**: Simulated booking PNRs (`GTO-6E-*`, `GTO-HTL-*`, `GTO-CAB-*`, `GTO-ACT-*`), Group Wallet ledger deductions, or structured policy block diagnostics.
- **Tools**: `verifyPrerequisites`, `verifyApprovals`, `debitGroupWallet`, `issueSimulatedVoucher`.
- **Decision Rights**: Executes simulated sandbox bookings ONLY after Rule 1, Rule 2, Rule 3, Rule 5, kill switch, and proposal-version checks pass.
- **Escalation Conditions**: Missing flight before hotel (Rule 5), stale approval (Test 12), kill switch active, or price spike > ₹1,500.

## 7. Support Agent (`POST /agent` `taskType: "disruption_recovery"`)
- **Inputs**: Simulated disruption events (`flight_delay`, `train_missed`, `weather_fog`), booked itinerary stops, `REPLAN_OPTIONS_MATRIX`, cancellation policies.
- **Outputs**: Downstream impact mapping, LLM-ranked recovery options (`DISRUPTION_RECOVERY_OUTPUT_SCHEMA`), threshold escalation alerts.
- **Tools**: `mapDisruptionImpact`, `evaluateRecoveryOptionsLLM`, `calculateCancellationRefund`, `requestOperationsApproval`.
- **Decision Rights**: Recommends recovery paths; authorized Admin / Operations approves material group changes or refunds above ₹5,000.
- **Escalation Conditions**: Group-wide schedule impact or refund/cost impact above configured financial approval thresholds.
