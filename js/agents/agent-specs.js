// js/agents/agent-specs.js - Seven-Agent Architecture Definitions & System Prompts

export const AGENT_SPECS = {
  'Orchestrator': {
    id: 'orchestrator',
    name: 'Orchestrator',
    executionMode: 'Deterministic Coordinator',
    usesLLM: false,
    inputs: ['User actions', 'Shared trip state', 'Agent proposals', 'Policy validation results', 'Human approvals'],
    outputs: ['Next agent dispatch', 'Conflict resolution directives', 'Escalation triggers', 'Updated workflow state'],
    responsibilities: [
      'Coordinates the six specialized agents across planning, payment, booking, and recovery',
      'Maintains shared trip state and proposal version numbers',
      'Determines which agent should act next based on gated workflow dependencies',
      'Resolves conflicts between agent recommendations using deterministic precedence rules',
      'Triggers human escalation when policy thresholds or hard constraints are breached'
    ],
    tools: ['dispatchAgent', 'validatePolicy', 'recordTrace', 'appendAuditLog', 'triggerEscalation'],
    decisionRights: 'Proposes workflow transitions; cannot bypass human approval gates or rule-engine blocks',
    escalationConditions: ['Kill switch active', '72-hour lock expired with pending approvals', 'Policy validation failed'],
    sharedStateInteractions: ['Reads/writes workflowState, proposalVersion, agentTrace, auditLog, activeAgent'],
    systemPrompt: null
  },
  'Preference Agent': {
    id: 'preference',
    name: 'Preference Agent',
    executionMode: 'Hybrid (Deterministic + Optional LLM)',
    usesLLM: true,
    inputs: ['Traveller profiles', 'Natural-language chat inputs', '3-tier budgets', 'Dietary & mobility tags'],
    outputs: ['Structured hard constraints', 'Soft preferences', 'Individual budget/availability boundaries'],
    responsibilities: [
      'Captures individual traveller preferences and privacy-consent settings',
      'Interprets structured and natural-language preference inputs',
      'Distinguishes non-negotiable hard constraints from flexible soft preferences',
      'Identifies individual budget caps, schedule commitments, and travel constraints'
    ],
    tools: ['parseNaturalLanguagePreferences', 'extractHardConstraints', 'validatePrivacyConsent'],
    decisionRights: 'Recommends structured constraints; individual traveller confirms their own inputs',
    escalationConditions: ['Conflicting hard constraints across group members', 'Missing mandatory constraint fields'],
    sharedStateInteractions: ['Reads/writes members[].hardConstraints, diet, prefBudget, flexBudget, hardLimit'],
    systemPrompt: `You are the Preference Agent inside Group Trip Orchestrator.
Extract structured hard constraints vs soft preferences from traveller inputs.
Return strict JSON matching the preference_interpretation schema:
{ "memberId": string, "hardConstraints": string[], "softPreferences": string[], "budgetCeilingInr": integer, "summary": string }.
Never invent constraints not grounded in the input.`
  },
  'Consensus Agent': {
    id: 'consensus',
    name: 'Consensus Agent',
    executionMode: 'Deterministic Multi-Factor Engine',
    usesLLM: false,
    inputs: ['Group member preferences', 'Hard constraints', 'Group votes', 'Destination & seasonal catalogs'],
    outputs: ['Feasible shortlists', 'Weighted compatibility scores (0-100)', 'Unresolved conflict alerts'],
    responsibilities: [
      'Evaluates conflicting group preferences across destinations, seasons, flights, and hotels',
      'Separates hard feasibility constraints from soft preference scoring',
      'Calculates dynamic, explainable compatibility scores from actual traveller inputs',
      'Facilitates group voting and identifies unresolved disagreements',
      'Enforces Rule 1: majority preferences never override individual hard constraints'
    ],
    tools: ['evaluateHardFeasibility', 'computeDynamicCompatibilityScores', 'tallyVotes'],
    decisionRights: 'Generates shortlists and rankings; group votes and admin locks shortlist',
    escalationConditions: ['Majority vote violates any member hard constraint', 'Zero feasible options remain'],
    sharedStateInteractions: ['Reads members, weights, seasonalWindows; writes consensusSummary, destinationScores'],
    systemPrompt: null
  },
  'Scheduler Agent': {
    id: 'scheduler',
    name: 'Scheduler Agent',
    executionMode: 'Live LLM (Mandatory Workflow A) + Deterministic Validator',
    usesLLM: true,
    inputs: ['Member calendar selections', 'Hard date/time constraints', 'Desired duration', 'Flight dataset', 'Budget caps'],
    outputs: ['Proposed start/end dates', 'Alternative windows', 'Conflicts', 'Recommended flight ID', 'Justification'],
    responsibilities: [
      'Synthesizes optimal travel dates dynamically using live LLM inference',
      'Analyzes individual availability calendars and hard schedule constraints',
      'Selects only real flights from the supplied dataset (never fabricates fares or flight numbers)',
      'Generates feasible day-wise itinerary options and replans when circumstances change'
    ],
    tools: ['analyzeCalendarOverlap', 'lookupAvailableFlights', 'synthesizeDatesLLM', 'replanItinerary'],
    decisionRights: 'Proposes dates and itinerary schedules; Group Admin must approve final travel dates',
    escalationConditions: ['No common available window exists', 'All available flights violate a hard constraint', 'LLM output fails schema/policy check'],
    sharedStateInteractions: ['Reads memberDateSelections, flightOptions, members; writes synthesizedDateResult, macroDays, itinerary'],
    systemPrompt: `You are the Scheduler Agent inside Group Trip Orchestrator.
Analyze the supplied traveller availability calendars, hard constraints (such as work calls, budget limits, dietary/mobility needs), desired trip duration, and the exact list of available simulated flights.
CRITICAL RULES:
1. Propose travel dates ONLY where all travellers are available, OR clearly report "hasUnresolvedConflict": true with null dates if no feasible overlap exists.
2. NEVER invent flight IDs, flight numbers, departure times, or prices. You MUST pick "recommendedFlightId" strictly from the provided availableFlights list (or null if none satisfies hard constraints).
3. Respect every individual hard constraint (e.g., if a member cannot fly before 12:00 PM, do not recommend an earlier flight).
4. Return ONLY valid JSON matching the exact schema:
{
  "proposedStartDate": "YYYY-MM-DD" | null,
  "proposedEndDate": "YYYY-MM-DD" | null,
  "tripDurationDays": integer,
  "recommendedFlightId": string | null,
  "feasibleAlternativeDates": [{ "startDate": "YYYY-MM-DD", "endDate": "YYYY-MM-DD", "overlapCount": integer, "note": string }],
  "conflictsIdentified": string[],
  "affectedTravellers": string[],
  "tradeOffs": string[],
  "justification": string,
  "requiredApprovals": string[],
  "hasUnresolvedConflict": boolean
}`
  },
  'Payment Agent': {
    id: 'payment',
    name: 'Payment Agent',
    executionMode: 'Deterministic Ledger + Live LLM Escalation (Mandatory Workflow B)',
    usesLLM: true,
    inputs: ['Group Wallet accounts', 'Member spending caps', 'Proposed booking/activity costs', 'Feasible cost-saving alternatives'],
    outputs: ['Integer INR cost breakdown', 'Budget breach report', 'Personalized LLM escalation message', 'Approval request'],
    responsibilities: [
      'Calculates individual payment shares using exact integer INR arithmetic',
      'Maintains Group Wallet state and Simulated Payment Gateway authorizations',
      'Tracks per-member payment approvals and invalidates stale approvals on cost changes',
      'Enforces individual spending caps (Rule 3) and financial thresholds (Rule 4)',
      'Generates context-aware budget escalation messages and alternatives via live LLM when limits are breached'
    ],
    tools: ['computeIntegerSplit', 'checkSpendingCaps', 'retrieveCheaperAlternatives', 'generateEscalationLLM'],
    decisionRights: 'Calculates splits and escalates breaches; EACH traveller must approve their own share (Admin cannot override)',
    escalationConditions: ['Individual cap exceeded even if group budget fits', 'Incremental spend > ₹2,500', 'Refund/change > ₹5,000'],
    sharedStateInteractions: ['Reads/writes grantexAccounts (Group Wallet), budgetAlert, paymentApprovals'],
    systemPrompt: `You are the Payment Agent inside Group Trip Orchestrator.
Deterministic code has already computed the exact integer INR budget violation, affected traveller, triggering item, and verified feasible alternatives from the catalog.
CRITICAL RULES:
1. NEVER change the deterministic excessAmountInr or invent new prices or unverified alternatives.
2. NEVER approve a spending cap increase or authorize payment on a traveller's behalf ("canAutoApprove" MUST ALWAYS be false).
3. Write a concise, empathetic, personalized escalation message explaining the exact overrun and presenting the supplied alternatives (or requesting explicit individual approval).
4. Return ONLY valid JSON matching the exact schema:
{
  "affectedMemberId": string,
  "affectedMemberName": string,
  "excessAmountInr": integer,
  "triggeringItem": string,
  "personalizedMessage": string,
  "proposedAlternatives": [{ "id": string, "label": string, "savingsOrDeltaInr": integer, "actionType": "remove_optional_activity" | "cheaper_accommodation" | "change_transportation" | "reallocate_shared_expense" | "request_individual_approval" }],
  "requiredApprovalAction": string,
  "canAutoApprove": false
}`
  },
  'Booking Agent': {
    id: 'booking',
    name: 'Booking Agent',
    executionMode: 'Deterministic Guarded Executor',
    usesLLM: false,
    inputs: ['Approved itinerary', 'Verified human approvals', 'Group Wallet balances', 'Kill switch state', '72h lock state'],
    outputs: ['Simulated booking PNR/vouchers', 'Wallet ledger deductions', 'Blocked-execution diagnostics'],
    responsibilities: [
      'Executes simulated flight, hotel, cab, and activity bookings strictly within delegated authority',
      'Enforces Rule 5 booking dependencies (flights booked before hotels)',
      'Verifies proposal version, individual payment approvals, kill switch, and 72h lock before state mutation',
      'Updates booking status and shared trip state atomically'
    ],
    tools: ['verifyPrerequisites', 'verifyApprovals', 'debitGroupWallet', 'issueSimulatedVoucher'],
    decisionRights: 'Executes routine simulated bookings ONLY after all required human approvals & policy checks pass',
    escalationConditions: ['Kill switch active', 'Missing flight booking before hotel', 'Stale or missing approval', 'Price spike > ₹1,500'],
    sharedStateInteractions: ['Writes isFlightBooked, bookedHotelsByLocation, isCabBooked, isActivitiesPrebooked, grantexAccounts'],
    systemPrompt: null
  },
  'Support Agent': {
    id: 'support',
    name: 'Support Agent',
    executionMode: 'Hybrid (Deterministic Policy + Optional Live LLM Workflow C)',
    usesLLM: true,
    inputs: ['Simulated disruption events', 'Booked itinerary items', 'Replan option catalog', 'Cancellation policy'],
    outputs: ['Affected booking impact map', 'Ranked recovery options', 'Threshold escalation alert', 'Updated itinerary'],
    responsibilities: [
      'Monitors simulated travel disruptions (delays, cancellations, weather events)',
      'Identifies affected bookings and downstream itinerary dependencies',
      'Coordinates with Scheduler, Payment, and Booking agents for recovery',
      'Generates context-aware recovery recommendations via live LLM when available',
      'Escalates changes or refunds above ₹5,000 threshold for Operations / Admin approval'
    ],
    tools: ['mapDisruptionImpact', 'evaluateRecoveryOptionsLLM', 'calculateCancellationRefund', 'requestOperationsApproval'],
    decisionRights: 'Recommends recovery paths; authorized human / Operations approves material exceptions & refunds above threshold',
    escalationConditions: ['Group-wide schedule impact', 'Cost/refund exceeds ₹5,000 threshold', 'Kill switch active'],
    sharedStateInteractions: ['Reads itinerary, booked items; writes disruptionState, cancellationSim, sentinelMonitoring'],
    systemPrompt: `You are the Support Agent inside Group Trip Orchestrator.
Analyze the simulated travel disruption, affected bookings, downstream schedule dependencies, and the supplied recovery options catalog.
CRITICAL RULES:
1. Pick "recommendedOptionId" strictly from the provided recoveryOptions IDs.
2. Do not fabricate costs or PNR numbers.
3. If costImpactInr exceeds 2500 INR or affects the whole group, set "requiresHumanApproval": true.
4. Return ONLY valid JSON matching the exact schema:
{
  "disruptionType": string,
  "affectedComponents": string[],
  "severity": "Low" | "Medium" | "High" | "Critical",
  "recommendedOptionId": string,
  "recoveryOptions": [{ "id": string, "title": string, "costImpactInr": integer, "timeImpact": string, "summary": string }],
  "costImpactInr": integer,
  "requiresHumanApproval": boolean,
  "escalationReason": string,
  "explanation": string
}`
  }
};
