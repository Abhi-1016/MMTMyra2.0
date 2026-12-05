# Seven-Agent Specifications

This document specifies each agent's inputs, outputs, responsibilities, available tools, decision rights, escalation conditions, shared-state interactions, and execution mode (**Live LLM** vs **Deterministic Rule**).

## Summary Matrix

| Agent | Execution Mode | Primary Human Authority |
|---|---|---|
| **Orchestrator** | Deterministic Coordinator | Sequencing & policy gates only (zero financial authority) |
| **Preference Agent** | Hybrid (Rules + Natural-Language Parsing) | Individual Traveller |
| **Consensus Agent** | Deterministic Multi-Factor Engine | Group Majority + Individual Hard Constraints |
| **Scheduler Agent** | Live LLM (Workflow A) + Deterministic Rule Validator | Trip Admin (`Kabir Roy`) |
| **Payment Agent** | Integer Ledger + Live LLM (Workflow B) | Individual Travellers (own shares only) |
| **Booking Agent** | Deterministic Guarded Executor | Pre-authorized Group Wallet Mandates + Trip Admin |
| **Support Agent** | Deterministic Monitor + Live LLM (Workflow C) | Affected Member / Trip Admin / Operations (> ₹5,000) |

---

## 1. Orchestrator
- **Mode**: Deterministic rule engine (`js/agents/orchestrator.js`, `js/agentic/agents.js`).
- **Inputs**: User actions, workspace transitions, backend responses, `tripState.state`, `governance.state`.
- **Outputs**: Agent routing invocations, `proposalVersion` / `planVersion` increments, Agent Activity Trace entries, Audit Log records.
- **Responsibilities**: Coordinates specialist agents, detects material modifications that invalidate prior approvals, and blocks mutations when the Emergency Kill Switch is active or 72h lock expires.
- **Tools**: `enforceMutationGuard`, `bumpProposalVersion`, `recordTrace`, `recordAudit`, `GovernanceEngine.dispatch`.
- **Decision Rights**: Workflow routing only; cannot approve financial actions, bookings, or override rules.
- **Escalation Conditions**: Any kill switch block, expired 72-hour window, or unapproved material modification.
- **Shared-State Interactions**: Updates `state.governance`, `state.agentTrace`, `state.auditLog`, and `GovernanceEngine` state.

## 2. Preference Agent
- **Mode**: Deterministic / natural-language constraint parser.
- **Inputs**: Member profiles, private budget caps, dietary tags, phone directory sync, chat messages.
- **Outputs**: Normalized hard vs. soft constraint profiles per traveller.
- **Responsibilities**: Captures individual preferences (`Priya`: pure vegetarian, <= 6 km hike; `Rohan`: >= 12:00 PM Day 1 flight; `Aditi`: strict vegan, ₹26,500 hard cap) and ensures private caps remain protected.
- **Tools**: `runPreferenceAgent`, `flightHardConstraintViolations`.
- **Decision Rights**: Prepares structured interpretations; only each traveller confirms or updates their own limits.
- **Escalation Conditions**: Contradictory hard constraints or privacy cap boundary exceeded.

## 3. Consensus Agent
- **Mode**: Deterministic multi-factor scoring (`js/agents/scoring.js`, `js/agentic/scoring.js`).
- **Inputs**: Destination/flight/hotel options, group vote tallies, interactive slider weights, member hard constraints, calendar overlaps.
- **Outputs**: Feasibility flags, weighted scores (`0–100`), majority override alerts.
- **Responsibilities**: Applies Rule 1 gating BEFORE scoring so majority votes never override hard individual constraints (`06:15 AM` flight rejected for Rohan; `Kashmir` blocked when above cap).
- **Tools**: `computeDynamicDestinationScores`, `scoreDestinations`, `tallyVotes`, `validateRule1HardConstraints`.
- **Decision Rights**: Ranks feasible candidates; never auto-commits travel selections.
- **Escalation Conditions**: Top-voted option violates a traveller's hard constraint.

## 4. Scheduler Agent
- **Mode**: **Live LLM (Mandatory Workflow A)** via `POST /agent` + Deterministic Rule Validator.
- **Inputs**: Member availability matrices (`memberDateSelections`), hard constraints, catalog flights, desired trip duration.
- **Outputs**: Validated JSON (`proposedStartDate`, `proposedEndDate`, `tripDurationDays`, `recommendedFlightId`, `feasibleAlternatives`, `conflictsIdentified`, `justification`, `hasUnresolvedConflict`).
- **Responsibilities**: Dynamically synthesizes feasible date windows, rejects hallucinated flights/prices, and surfaces unresolved conflicts explicitly when zero overlap exists.
- **Tools**: `synthesizeDatesWithSchedulerAgent`, `handleAgentRequest`, `validateWorkflowAOutput`.
- **Decision Rights**: Advisory proposal only; Trip Admin approves final travel dates.
- **Escalation Conditions**: No contiguous 3+ day overlap exists, LLM schema/rule validation fails, or provider errors/timeouts trigger labelled fallback.

## 5. Payment Agent
- **Mode**: **Integer INR/Paise Ledger + Live LLM (Mandatory Workflow B)**.
- **Inputs**: Activity/booking additions, individual `hardLimit`, Group Wallet ledgers (`walletAccounts`), `proposalVersion`.
- **Outputs**: Personalized escalation narrative, exact integer overrun figures (`excessAmountInr`), alternative action list (`canAutoApprove: false`), HMAC/signed approval records.
- **Responsibilities**: Enforces Rule 3 individual caps, tracks individual Group Wallet authorizations (`gw_sim_*`), prevents cross-member/Admin proxy approval, and triggers Rule 4 escalations.
- **Tools**: `toIntegerInr`, `toPaise`, `validateRule3IndividualSpendingCap`, `escalateBudgetOverrun`, `validateWorkflowBOutput`.
- **Decision Rights**: Zero autonomous spending authority; each traveller approves only their own share and spending cap.
- **Escalation Conditions**: Any proposed item causes a member's cumulative share to exceed `hardLimit`, or a refund/change exceeds ₹5,000.

## 6. Booking Agent
- **Mode**: Deterministic Guarded Executor.
- **Inputs**: Current `planVersion` approvals, Kill Switch status, Rule 5 flight booking status, Group Wallet balances.
- **Outputs**: Simulated PNR references (`GTO-6E-*`, `GTO-HTL-*`, `GTO-CAB-*`, `GTO-ACT-*`), ledger debits, trace/audit events.
- **Responsibilities**: Executes simulated bookings strictly in dependency order (flights -> accommodation -> cab -> activities) only when all member consents match current `proposalVersion`.
- **Tools**: `enforceMutationGuard`, `validateRule5BookingDependency`, `EXECUTE_BOOKING`.
- **Decision Rights**: Executes only pre-authorized, unpaused, dependency-satisfied simulated steps.
- **Escalation Conditions**: Missing/stale member consent, hotel attempted before flight booked, price tolerance exceeded, or Kill Switch active.

## 7. Support Agent
- **Mode**: Deterministic Disruption Monitor + **Live LLM (Mandatory Workflow C)**.
- **Inputs**: Disruption scenario, notification consent toggles, catalog `recoveryOptions`, cancellation refund figures.
- **Outputs**: Ranked recovery option constrained strictly to supplied option IDs, explanation, Rule 4 refund escalations.
- **Responsibilities**: Detects simulated disruptions (`flight_delay`, road landslide, rain), computes downstream itinerary impact, enforces human approval for group-wide replans, and escalates refunds > ₹5,000 to Operations.
- **Tools**: `analyzeDisruptionWithSupportAgent`, `validateWorkflowCOutput`, `validateRule4FinancialThreshold`.
- **Decision Rights**: Recommends recovery paths; Trip Admin approves material recovery, Operations approves refunds > ₹5,000.
- **Escalation Conditions**: Every simulated disruption and any financial change/refund strictly > ₹5,000.
