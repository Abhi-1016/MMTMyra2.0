# Group Trip Orchestrator — 5-Friend End-to-End MAAO Demonstration Guide

This walkthrough demonstrates all 17 steps of the 5-friend collaborative trip planning scenario.

## Prerequisites

1. Configure `.env` (copy `.env.example` to `.env` and set `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL`).
2. Start the server:
   ```bash
   node scratch/server.js
   ```
3. Open `http://localhost:8080/index.html`.
4. Confirm the top transparency banner displays **`Live LLM Mode (gemini / gemini-3.5-flash-lite)`** (or **`Simulation Mode`** when no API key is configured).

## Step-by-Step Live Walkthrough (5 Friends: Kabir, Priya, Rohan, Tanya, Aditi)

1. **Initialize 5-Friend Scenario**: On the home page, click **`👥 Initialize 5-Friend Demo`** (or inside the workspace click **`👥 5-Friend Demo`**).
   - Loads 5 travellers: Kabir Roy (Trip Admin), Priya Menon (Strict Vegetarian), Rohan Varma (11:30 AM client call constraint, private ₹29,000 cap), Tanya Sen (Photography/Cliffside stays), and Aditi Rao (Strict Vegan, ₹26,500 hard cap).
2. **Preference Agent Identification**: Open **`🛡️ Agent Trace & Governance`** in the right-hand Review Canvas to inspect the initial **Preference Agent** and **Consensus Agent** trace records.
3. **Dynamic Consensus Scoring & Shortlist**: Open **`🗺️ Destination Intel`** to inspect the dynamic compatibility ranking and adjust weights with the sliders. Observe that **Rule 1** gates destinations exceeding member hard limits.
4. **Group Seasonal Voting**: In Stage 1 (`Seasons`), switch perspectives using the header persona dropdown (`Kabir`, `Priya`, `Rohan`, `Tanya`, `Aditi`) and cast votes, then have **Kabir (Admin)** confirm the travel window.
5. **Live LLM Date Synthesis (Mandatory Workflow A)**: In Stage 2 (`Calendar`), mark or record availabilities and click **`✨ Re-Synthesize Dates with Scheduler Agent (Live LLM)`**.
   - Calls `POST /agent` (`Scheduler Agent` -> `date_synthesis`).
   - Rule Engine validates that the proposed dates exist in all 5 calendars and that the recommended flight (`departureHour >= 12`) clears Rohan's 11:30 AM demo call.
6. **Group Admin Approves Dates**: Kabir clicks **`Approve Travel Window & Group Dates`** to unlock the Macro Itinerary.
7. **Activity Budget Escalation (Mandatory Workflow B)**: Switch persona to **Rohan** (`user-3`) in Stage 4 (`Day Activities`) and add a high-cost activity that exceeds his ₹29,000 individual cap.
   - **Payment Agent** detects the exact integer INR violation and calls `POST /agent` (`budget_escalation`) to generate a personalized message and verified lower-cost alternatives.
   - Rohan explicitly chooses either to keep his cap or approve the cap increase (Admin Kabir cannot approve on Rohan's behalf).
8. **Individual Group Wallet Approvals (Decision Rights)**: In Stage 6 (`Group Wallet`), switch persona to each friend (`Kabir`, `Priya`, `Rohan`, `Tanya`, `Aditi`) and authorize their own share. Attempting to authorize another member's share triggers a `DECISION_RIGHTS` policy block.
9. **Dependency-Gated Simulated Bookings (Rule 5)**:
   - Attempting to skip flights and book hotels triggers **Rule 5** (`RULE_5_BOOKING_DEPENDENCY`).
   - Execute Flight booking (`GTO-6E-*`), then Location 1 & 2 Hotel bookings (`GTO-HTL-*`), Cab Fleet (`GTO-CAB-*`), and Activity Passes (`GTO-ACT-*`).
10. **Live Agent Trace Panel**: Switch to **`🛡️ Agent Trace & Governance`** and filter by `LLM Actions`, `Rule Engine`, `Human Approvals`, `Exceptions`, and `Executed`. Expand any event to inspect all 12 fields.
11. **Dynamic Disruption Recovery (Support Agent)**: Switch to **`🛰️ Support Agent & Radar`**, trigger `IndiGo 6E-2089 Delayed by 2.5 Hours`, select Group scope, and have Admin Kabir approve the recovery plan.
12. **Emergency Kill Switch & Audit Log**: Click **`🛑 Pause Autonomous Execution`** in the top bar. Verify bookings and itinerary edits are blocked while the **Append-Only Audit Trail** and monitoring metrics remain accessible. Resume execution as Admin Kabir.
