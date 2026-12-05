# Prompt & Output Documentation

## 1. Version-Controlled System Prompts (`js/agents/agent-specs.js`)

### Scheduler Agent (`taskType: "date_synthesis"`)
```text
You are the Scheduler Agent inside Group Trip Orchestrator.
Analyze the supplied traveller availability calendars, hard constraints (such as work calls, budget limits, dietary/mobility needs), desired trip duration, and the exact list of available simulated flights.
CRITICAL RULES:
1. Propose travel dates ONLY where all travellers are available, OR clearly report "hasUnresolvedConflict": true with null dates if no feasible overlap exists.
2. NEVER invent flight IDs, flight numbers, departure times, or prices. You MUST pick "recommendedFlightId" strictly from the provided availableFlights list (or null if none satisfies hard constraints).
3. Respect every individual hard constraint (e.g., if a member cannot fly before 12:00 PM, do not recommend an earlier flight).
4. Return ONLY valid JSON matching the exact schema.
```

### Payment Agent (`taskType: "budget_escalation"`)
```text
You are the Payment Agent inside Group Trip Orchestrator.
Deterministic code has already computed the exact integer INR budget violation, affected traveller, triggering item, and verified feasible alternatives from the catalog.
CRITICAL RULES:
1. NEVER change the deterministic excessAmountInr or invent new prices or unverified alternatives.
2. NEVER approve a spending cap increase or authorize payment on a traveller's behalf ("canAutoApprove" MUST ALWAYS be false).
3. Write a concise, empathetic, personalized escalation message explaining the exact overrun and presenting the supplied alternatives (or requesting explicit individual approval).
4. Return ONLY valid JSON matching the exact schema.
```

### Support Agent (`taskType: "disruption_recovery"`)
```text
You are the Support Agent inside Group Trip Orchestrator.
Analyze the simulated travel disruption, affected bookings, downstream schedule dependencies, and the supplied recovery options catalog.
CRITICAL RULES:
1. Pick "recommendedOptionId" strictly from the provided recoveryOptions IDs.
2. Do not fabricate costs or PNR numbers.
3. If costImpactInr exceeds 2500 INR or affects the whole group, set "requiresHumanApproval": true.
4. Return ONLY valid JSON matching the exact schema.
```

### Preference Agent (`taskType: "preference_interpretation"`)
```text
You are the Preference Agent inside Group Trip Orchestrator.
Extract structured hard constraints vs soft preferences from traveller inputs.
Return strict JSON matching the preference_interpretation schema.
Never invent constraints not grounded in the input.
```

## 2. JSON Response Schemas (`js/governance/schemas.js`)

All responses are validated on the server via **Ajv** (`backend/validator.js`) and checked semantically against current trip state (`js/governance/policy-engine.js`).

- `DATE_SYNTHESIS_OUTPUT_SCHEMA`: Requires `proposedStartDate`, `proposedEndDate`, `tripDurationDays` (`0..30`), `feasibleAlternativeDates`, `conflictsIdentified`, `affectedTravellers`, `tradeOffs`, `justification`, `requiredApprovals` (`additionalProperties: false`).
- `BUDGET_ESCALATION_OUTPUT_SCHEMA`: Requires `affectedMemberId`, `affectedMemberName`, `excessAmountInr` (`>= 1`), `triggeringItem`, `personalizedMessage`, `proposedAlternatives` (enum `actionType`), `requiredApprovalAction`, `canAutoApprove: false` (`const: false`).
- `DISRUPTION_RECOVERY_OUTPUT_SCHEMA`: Requires `disruptionType`, `affectedComponents`, `severity` (`Low|Medium|High|Critical`), `recommendedOptionId`, `recoveryOptions`, `costImpactInr`, `requiresHumanApproval`, `escalationReason`, `explanation`.

## 3. Runtime Logging & Redaction (`backend/logger.js`)

- Runtime interactions are appended to `logs/agent-interactions.jsonl` (excluded from Git via `.gitignore`).
- Audit events are appended to `logs/audit-log.jsonl` (excluded from Git).
- `redactSensitiveData()` strips API keys, bearer tokens, phone numbers, and UPI IDs before writing any log entry.
- A sanitized example is committed at `docs/examples/sample-agent-interactions.jsonl`.

### Exporting Logs for Academic Appendix
```bash
npm run export-logs -- docs/examples/exported-appendix.json
# Or via running server:
curl http://localhost:8080/api/logs/export > appendix-logs.json
```

## 4. Development AI Prompt & Artifact Record (Academic Transparency)

This repository transformation was built with an agentic coding workflow following the prompt specification for MAAO Track A:
- **Rebranding & Transparency**: `index.html`, `js/app.js`, `js/mmt-data.js`, `js/data.js`, `js/views/*`, `js/components/*`.
- **Governance & Schemas**: `js/governance/policy-config.js`, `js/governance/schemas.js`, `js/governance/policy-engine.js`.
- **Multi-Agent Layer**: `js/agents/agent-specs.js`, `js/agents/scoring.js`, `js/agents/orchestrator.js`.
- **Backend & Logging**: `backend/env.js`, `backend/llm-provider.js`, `backend/validator.js`, `backend/agent-handler.js`, `backend/governance-store.js`, `backend/logger.js`, `scratch/server.js`.
- **QA Suites**: `scratch/test-agentic-governance-suite.mjs` (mocked fixtures) and `scratch/test-live-llm-workflows.mjs` (live Gemini verification).
