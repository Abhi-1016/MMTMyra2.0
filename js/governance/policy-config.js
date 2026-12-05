// js/governance/policy-config.js - Centralized Deterministic Governance Policy Configuration

export const POLICY_CONFIG = {
  productName: 'Group Trip Orchestrator',
  walletName: 'Group Wallet',
  paymentGatewayName: 'Simulated Payment Gateway',
  supportAgentName: 'Support Agent',

  // Rule 2: 72-Hour Plan Lock
  planLockDurationHours: 72,
  planLockDurationMs: 72 * 60 * 60 * 1000,

  // Rule 3 & 4: Monetary & Financial Approval Thresholds (Integer INR)
  currencyUnit: 'INR',
  defaultIndividualCapInr: 28000,
  financialApprovalThresholdInr: 2500, // Incremental spend above ₹2,500 requires explicit individual approval
  refundApprovalThresholdInr: 5000,    // Changes or refunds above ₹5,000 require Operations + Admin approval
  priceToleranceCapInr: 1500,          // Max automated price variance before Level 5 human escalation

  // Rule 5: Strict Booking Dependency Order
  bookingDependencyOrder: ['flight', 'hotel', 'cab', 'activities'],

  // Explicit Workflow States (Section 7)
  workflowStates: [
    'Proposed',
    'Validation pending',
    'Validation failed',
    'Awaiting human approval',
    'Approved',
    'Rejected',
    'Executed',
    'Escalated',
    'Cancelled'
  ],

  // Section 12: Governance & Monitoring Thresholds
  monitoringThresholds: {
    auditErrorRateMaxPct: 1.0,             // Alert above 1%
    approvalRateMinPct: 80.0,              // Alert below 80%
    invitationAcceptanceRateMinPct: 40.0,  // Alert below 40%
    paymentFailureRateMaxPct: 10.0         // Alert above 10%
  },

  // Section 10: Dynamic Consensus Scoring Weights (sum = 100)
  defaultScoringWeights: {
    prefFit: 25,
    budgetFit: 20,
    expValue: 15,
    convenience: 15,
    qualityTrust: 10,
    flexibility: 10,
    availability: 5
  },

  // Section 7: Decision Rights Matrix
  decisionRights: [
    { decision: 'Preference interpretation', agent: 'Preference Agent', humanAuthority: 'Individual traveller confirms inputs', scope: 'self' },
    { decision: 'Destination shortlist', agent: 'Consensus Agent', humanAuthority: 'Group votes', scope: 'group' },
    { decision: 'Travel date selection', agent: 'Scheduler Agent', humanAuthority: 'Group admin approves dates', scope: 'admin' },
    { decision: 'Individual payment allocation', agent: 'Payment Agent', humanAuthority: 'Each traveller approves their own share', scope: 'individual_owner' },
    { decision: 'Routine simulated booking', agent: 'Booking Agent', humanAuthority: 'Execution within delegated authority after required approvals', scope: 'delegated_after_approval' },
    { decision: 'Disruption recovery', agent: 'Support Agent', humanAuthority: 'Authorized human approves material exceptions', scope: 'admin_or_affected' },
    { decision: 'Changes and refunds above threshold', agent: 'Support & Payment Agents', humanAuthority: 'Operations approval', scope: 'operations' }
  ]
};
