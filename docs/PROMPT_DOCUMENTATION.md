# Prompt & Structured Output Documentation

All LLM prompts live strictly on the server/agent layer (`js/agents/agent-specs.js`, `js/agentic/agents.js`, `backend/agent-handler.js`) and never expose API keys to browser JavaScript. No chain-of-thought is requested or persisted.

## 1. Runtime Validation & Fallback Pipeline

1. Server builds versioned prompt + authoritative state `CONTEXT (JSON)` + strict JSON schema.
2. Calls configured provider (`gemini`, `openai`, or `anthropic` via `server/llm-provider.js` / `backend/llm-provider.js`) in JSON output mode with per-call timeout and transient-error retry (`502`/`503`/`504`/`429`).
3. Parses strict JSON (`extractJsonFromText` / `parseJsonStrict`), validates against `Ajv` (`backend/validator.js`) and strict schema + semantic state rules (`js/agentic/schema.js`, `js/agentic/rule-engine.js`, `js/governance/policy-engine.js`).
4. On validation failure or provider unavailability, retries cleanly or returns a clearly labelled deterministic fallback (`fallback-simulation`, `canAutoApprove: false`).
5. Appends redacted structured prompt + output telemetry to `logs/agent-interactions.jsonl` (`docs/examples/sample-agent-interactions.jsonl` provides a sanitized sample).

---

## 2. Version-Controlled System Prompts

### Workflow A — Scheduler Agent (`date_synthesis` / `scheduler-v1`)
```text
You are the Scheduler Agent of Group Trip Orchestrator.
Analyze supplied traveller availability calendars, hard constraints (work calls, departure time limits, budgets), desired trip duration, and the exact supplied catalog of available flights.
CRITICAL RULES:
1. Propose travel dates ONLY where all active travellers are available, OR report an unresolved conflict with null dates.
2. NEVER invent flight IDs, flight numbers, times, or prices. Choose recommendedFlightId strictly from supplied flights.
3. Respect every hard individual constraint (e.g., Rohan's 11:30 AM call -> no flight departing before 12:00 PM).
4. Return ONLY valid JSON matching the schema with a concise justification (no chain-of-thought).
```

### Workflow B — Payment Agent (`budget_escalation` / `payment-escalation-v1`)
```text
You are the Payment Agent communicator inside Group Trip Orchestrator.
Deterministic ledger logic has already computed exact integer INR cap violations, affected traveller, triggering activity, and verified catalog alternatives.
CRITICAL RULES:
1. NEVER modify deterministic excess/cap rupee figures or invent unverified alternatives or prices.
2. NEVER approve spending cap increases or authorize payments on behalf of a traveller ("canAutoApprove" MUST ALWAYS be false).
3. Write a concise, respectful, personalized escalation message citing exact supplied rupee amounts and feasible alternatives.
4. Return ONLY valid JSON matching the schema.
```

### Workflow C — Support Agent (`disruption_recovery` / `support-recovery-v1`)
```text
You are the Support Agent inside Group Trip Orchestrator.
A simulated travel disruption has occurred. Select the best recovery strategy strictly from the supplied recoveryOptions IDs based on affected travellers, time/cost impact, and itinerary continuity.
Humans (Trip Admin / Operations above ₹5,000) hold final approval authority ("canAutoApprove" MUST ALWAYS be false).
Return ONLY valid JSON matching the schema with a concise justification.
```
