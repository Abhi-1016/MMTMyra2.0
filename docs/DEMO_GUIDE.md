# Demo Guide (≈10 minutes)

## Start

```bash
cp .env.example .env        # put your Gemini key in LLM_API_KEY (optional)
npm start                   # = node scratch/server.js → http://localhost:8080/index.html
```

The header pill shows **Live LLM · <model>** when the key works, otherwise **Simulation Mode — Live LLM inference unavailable.** Opening the static site (GitHub Pages) always runs Simulation Mode in the browser.

Open **🛡️ Governance Console → Agent Workflows → Reset demo (admin)** before each run. Switch personas with the header selector (Kabir = Trip Admin, Priya/Rohan/Ananya = members, Aditi = invited member, Operations Desk).

## Script

1. **Consensus with hard constraints**: as Priya click *Set my cap ₹24,000*. As Kabir, *Consensus Agent: score destinations* → Kashmir (package minimum ₹26,000) is `Hard feasible: no` with score 0; other rows show normalised factors and synthetic flags. Vote Kashmir as Kabir, Priya and Rohan, then *Close vote* as Kabir → the majority is overridden and the reason is shown.
2. **Live date synthesis** (Kabir): *Synthesize group dates* → Approvals shows a `live-llm` proposal with window, flight, alternatives, trade-offs and `PASS: schema + semantic`. Change a traveller's availability (Priya: toggle dates) and synthesise again → a different window. Approve as Kabir. The chat workspace and header travel window update.
3. **Budget escalation** (Aditi): *Accept invitation*, *Toggle act-203*, then *Toggle act-304* → deterministic cap breach (₹25,900 vs ₹25,000, excess ₹900), activity held, live personalised message. Switch to Kabir → he cannot approve it; switch back to Aditi → approve or reject.
4. **Individual payment consent**: each traveller clicks *Approve my share*. As Kabir, try booking before everyone consents → blocked, listing who is missing.
5. **Booking dependencies**: try *Execute hotel* before flight → blocked; flight → hotel → cab succeeds; wallet ledger debits ≤ approved amounts.
6. **Approval invalidation**: as a member toggle an activity → plan version increments, consents show ⚠️ stale, booking blocked until re-consent.
7. **Kill switch**: *Pause Autonomous Execution* → try synthesising or booking → blocked; monitoring still visible; resume as Kabir.
8. **Disruption & threshold**: *Trigger: flight delay* → Support Agent recommends a recovery option (live LLM) for admin approval. *Refund ₹8,000* → requires Operations; switch to Operations Desk to approve.
9. **72-hour lock**: *Advance clock 72h* → countdown shows locked; plan changes become governed amendments needing admin + Operations.
10. **Transparency**: Agent Trace filters (LLM / Rule engine / Human / Exceptions / Executed), Audit Log hash chain, Monitoring statuses, Agents tab specs.

## Failure demo

Stop the server and set `LLM_API_KEY=invalid` (or remove it), restart → proposals are labelled `fallback-simulation` with the real failure reason, still require human approval, and `LLM_FAILURE` appears in the audit log.
