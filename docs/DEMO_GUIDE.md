# Group Trip Orchestrator — Live 5-Friend Demonstration Guide

## Prerequisites

```powershell
# In Windows PowerShell (use npm.cmd if ExecutionPolicy blocks npm.ps1)
cd "C:\Users\Abhirup Sarkar\MMTMyra2.0"
npm.cmd install
# Ensure .env contains LLM_PROVIDER=gemini, LLM_API_KEY=<server-key>, LLM_MODEL=gemini-3.5-flash-lite
$env:PORT=8089; node scratch/server.js   # or default port 8080 if free
```
Open `http://localhost:8089/index.html` (or `http://localhost:8080/index.html`).

---

## Step-by-Step MAAO Walkthrough

1. **Verify Live Mode & Synthetic Data Disclosure**:
   - Inspect the sticky governance bar (`#gto-governance-bar`) at the top: it shows **Academic Proof of Concept**, **`Live LLM Mode (gemini / gemini-3.5-flash-lite)`**, the ticking **72h planning window**, **Plan v1**, **Pause Autonomous Execution**, and **Governance Console**.
2. **Launch the 5-Friend Scenario (`#btn-init-5friend-demo`)**:
   - Click **`👥 Initialize 5-Friend Demo`** on the landing page (or **`👥 5-Friend Demo`** inside the workspace header).
   - Loads 5 travellers (`Kabir`, `Priya`, `Rohan`, `Tanya`, `Aditi` — strict vegan with ₹26,500 cap) and logs initial **Preference Agent** & **Consensus Agent** traces.
3. **Inspect Agent Trace & Governance Controls (`#tab-preview-governance` or `Governance Console`)**:
   - Open **`🛡️ Agent Trace & Governance`** in the Review Canvas (or click **`🛡️ Governance Console`** in the top bar) to view open decisions, filterable Agent Trace, 4 Monitoring Thresholds (`N/A` before denominator > 0), and the Append-Only Audit Trail.
4. **Dynamic Consensus Scoring (`#tab-preview-intel`)**:
   - Adjust the 4 interactive preference weight sliders to watch rankings recalculate live, while **Rule 1** keeps hard-constraint violations (`Kashmir` above budget cap) blocked.
5. **Intelligent Date Synthesis — Mandatory Workflow A**:
   - Proceed through Seasonal Consensus (`Seasons`) to the Calendar stage, toggle availability dates, and click **`✨ Re-Synthesize Dates with Scheduler Agent (Live LLM)`**.
   - Calls `POST /agent` (`gemini-3.5-flash-lite`), validates proposed dates against all 5 calendars and Rohan's 11:30 AM call constraint, and awaits **Trip Admin (`Kabir`)** approval.
6. **Individual Budget Cap Escalation — Mandatory Workflow B**:
   - In Step 2 (`Activities`), switch perspective to `Rohan` and try adding an optional activity exceeding `hardLimit` (`₹29,000`).
   - Deterministic Rule 3 blocks automatic inclusion; **Payment Agent** generates a personalized escalation explanation via `POST /agent` (`canAutoApprove: false`) requiring explicit individual approval.
7. **Individual Payment Consents, Approval Invalidation & Booking Dependencies**:
   - In **Group Wallet (`wallet_accounts`)**, verify `Kabir` cannot approve `Priya`'s payment share (`Decision Rights`).
   - Have each traveller authorize their own share, then switch Transit Mode (`Select Train` / `Flight`) to trigger `bumpProposalVersion` and **Approval Invalidation** requiring re-confirmation.
   - Verify **Rule 5** blocks Hotel booking if Flights are skipped (`RULE_5_BOOKING_DEPENDENCY`).
8. **Emergency Kill Switch & Post-Booking Rule 4**:
   - Click **`🛑 Pause Autonomous Execution`** (`#gov-kill-btn` / `#btn-ws-kill-switch`) and confirm autonomous mutations/bookings are blocked (`HTTP 403`/`409`) while audit logs remain readable.
   - Resume execution, test the Cancellation Simulator (`Rule 4` Operations approval above ₹5,000 using persona `Operations Desk`), and run the Support Agent disruption simulator (Workflow C).
