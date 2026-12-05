// js/agentic/policy.js - Centralised, illustrative governance policy for the Group Trip Orchestrator.
// All thresholds live here so that rules are not scattered across modules. Values are illustrative defaults
// for the academic proof of concept and are documented in docs/GOVERNANCE.md.

export const POLICY = Object.freeze({
  version: "2026.12-poc",

  // Rule 2: 72-hour plan lock
  planLockHours: 72,
  governedAmendmentHours: 24,

  // Rule 4: Financial approval threshold (integer rupees). Any single additional expenditure, change or refund
  // strictly above this value additionally requires approval from the Operations role.
  financialApprovalThresholdInr: 5000,

  // Illustrative group budget definition used for "group budget satisfied" checks.
  groupBudgetPerPersonInr: 34000,

  // Scheduler constraints
  minTripDays: 3,
  maxTripDays: 6,

  // LLM safety rails
  llmMaxRetries: 1,
  llmTimeoutMs: 25000,

  // Roles allowed to perform governed actions
  roles: Object.freeze({
    admin: "Trip Admin",
    member: "Member",
    operations: "Operations"
  }),

  // Consensus scoring weights (soft preferences only; hard constraints decide feasibility)
  scoringWeights: Object.freeze({
    dateCompatibility: 0.30,
    budgetCompatibility: 0.25,
    preferenceAlignment: 0.20,
    voteAlignment: 0.15,
    travelConvenience: 0.10
  }),

  // Monitoring alarm thresholds (§12)
  monitoring: Object.freeze({
    minSampleSize: 5,
    auditErrorRateMax: 0.01,
    approvalRateMin: 0.80,
    invitationAcceptanceMin: 0.40,
    paymentFailureRateMax: 0.10
  }),

  // Booking dependency graph (Rule 5): booking type -> prerequisites that must be booked or explicitly skipped
  bookingDependencies: Object.freeze({
    flight: [],
    hotel: ["flight"],
    cab: ["hotel"],
    activities: ["hotel"]
  })
});
