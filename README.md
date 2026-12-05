# Group Trip Orchestrator (prototype)

A Track A prototype for the MAAO term project: an agentic redesign of group trip planning for an online travel agency. One orchestrator coordinates six agents; agents **propose**, a rule engine **verifies**, and people **approve** anything involving money.

All travellers, prices, flights, hotels and availability in this repo are **synthetic demo data**.

## What is real and what is simulated

| Part | Status |
|---|---|
| **Scheduler agent** (proposes travel window and outbound flight) | **Live LLM call** via the server's `/agent` endpoint. Output is checked by the rule engine before use. |
| **Consensus agent** (explains a blocked over-budget activity and recommends a next step) | **Live LLM call**, checked by the rule engine (no leaked private budgets, valid alternatives only). |
| **Rule engine** (`js/agents/rule-engine.js`) | Deterministic code: common availability, hard constraints, cheapest feasible flight, budget privacy, approval gates. Unit-tested. |
| **Audit log, kill switch, plan-lock clock** | Real, in the Agent trace panel (bottom-right). Export the log as JSON. |
| Preference, Payment, Booking and Support agents | **Scripted** state-machine steps, not LLM-backed. Bookings and payments are mocked. |
| Chat commands (`@Orchestrator swap Day 2 and Day 3`) | Regex parsing, not an LLM. |
| Flight, hotel, cab and activity catalogues, member date picks | Synthetic input data in `js/ota-data.js` and `js/ota-state.js`. |

If no LLM key is configured, the two live agent steps show as **unavailable** in the chat and the trace panel. There is no canned fallback output.

## How decision rights work

| Decision | Agent does | A person decides | Hard rule (in code) |
|---|---|---|---|
| Dates | Scheduler proposes a window and flight | Trip admin approves | Dates must be free for everyone; flight must meet every hard constraint and be the cheapest feasible |
| Budget | Consensus explains and recommends | The affected member approves a higher cap | A hard budget limit beats the group's wish; private budgets are never stated in chat |
| Payment | Reminders and mandate set-up | Each member authorises their own share; admin confirms the pool | Pool cannot be confirmed until every member has authorised (the "Fast-Track (Demo)" button bypasses this and is logged as a demo shortcut) |
| Booking | Booking steps run in order | Admin confirms the pool first | The kill switch blocks every booking action and every LLM call |

The plan-lock clock records how long the group took to lock its plan against the 72-hour target.

## Running it

Requires Node 18+. No dependencies.

```bash
# Pick ONE provider (the key stays on the server and is never sent to the browser)
ANTHROPIC_API_KEY=... node scratch/server.js
OPENAI_API_KEY=...    node scratch/server.js
GEMINI_API_KEY=...    node scratch/server.js
```

Open http://127.0.0.1:8080/index.html. The server binds to localhost only, because `/agent` spends your API key.

Optional environment variables: `LLM_PROVIDER`, `LLM_MODEL` (defaults: `claude-sonnet-5-5`, `gpt-4o-mini`, `gemini-2.0-flash`; change them if your account uses other models), `PORT`, `HOST`, `AGENT_LOG_DIR`.

The static GitHub Pages version cannot call `/agent`, so the live agents only work when you run the server locally. Demo from the local server, or record a screen capture of it.

### Demo path for the two live agents

1. Open the chat and move to the calendar step; use the calendar action that records everyone's dates. The Scheduler agent runs and its proposal appears with every rule check ticked in the Agent trace panel.
2. On the activities step, add an activity that pushes a member over their personal budget. The rule blocks it, then the Consensus agent explains and recommends. The member approves a higher cap to add it.
3. Flip the kill switch and try a booking step: it is blocked and logged.

## Prompts and outputs for the report appendix

Every LLM call (system prompt, input, raw reply, parsed output, model, latency) is appended to `agent-logs/agent-log.jsonl`. System prompts are in `scratch/agent-prompts.js`. The audit log can also be exported from the trace panel.

## Tests

```bash
node scratch/test-agents.js            # agents, rule engine, /agent endpoint (fake provider), kill switch, approvals
node scratch/test-end-to-end-booking-flow.js
node scratch/test-calendar-macro-gating.js
# ...and the other scratch/test-*.js suites
```

Known pre-existing failures (unchanged by this work): `test-state.js`, `test-enhancements-round3.js` (cuisine stop insertion) and one assertion in `test-render-macro-cards.js` (a chat-tag chip).

## Not done yet

- Operations approval above a set amount for changes and refunds is not implemented as a rule.
- `js/components/scoring-engine.js` still uses fixed demo factors.
- Flight and hotel `feasibilityNote` strings in `js/ota-data.js` are static catalogue annotations, not agent output.
