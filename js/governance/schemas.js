// js/governance/schemas.js - JSON Schemas for /agent Requests and Structured Agent Outputs

export const AGENT_REQUEST_SCHEMA = {
  type: 'object',
  required: ['agentName', 'taskType', 'correlationId'],
  additionalProperties: true,
  properties: {
    agentName: {
      type: 'string',
      enum: [
        'Orchestrator',
        'Preference Agent',
        'Consensus Agent',
        'Scheduler Agent',
        'Payment Agent',
        'Booking Agent',
        'Support Agent'
      ]
    },
    taskType: {
      type: 'string',
      enum: [
        'date_synthesis',
        'budget_escalation',
        'disruption_recovery',
        'preference_interpretation'
      ]
    },
    correlationId: { type: 'string', minLength: 3, maxLength: 128 },
    tripContext: { type: 'object' },
    travellerPreferences: { type: 'array' },
    budgetConstraints: { type: 'object' },
    currentState: { type: 'object' }
  }
};

export const DATE_SYNTHESIS_OUTPUT_SCHEMA = {
  type: 'object',
  required: [
    'proposedStartDate',
    'proposedEndDate',
    'tripDurationDays',
    'feasibleAlternativeDates',
    'conflictsIdentified',
    'affectedTravellers',
    'tradeOffs',
    'justification',
    'requiredApprovals'
  ],
  additionalProperties: false,
  properties: {
    proposedStartDate: { type: ['string', 'null'] },
    proposedEndDate: { type: ['string', 'null'] },
    tripDurationDays: { type: 'integer', minimum: 0, maximum: 30 },
    recommendedFlightId: { type: ['string', 'null'] },
    feasibleAlternativeDates: {
      type: 'array',
      items: {
        type: 'object',
        required: ['startDate', 'endDate', 'overlapCount'],
        additionalProperties: true,
        properties: {
          startDate: { type: 'string' },
          endDate: { type: 'string' },
          overlapCount: { type: 'integer', minimum: 0 },
          note: { type: 'string' }
        }
      }
    },
    conflictsIdentified: {
      type: 'array',
      items: { type: 'string' }
    },
    affectedTravellers: {
      type: 'array',
      items: { type: 'string' }
    },
    tradeOffs: {
      type: 'array',
      items: { type: 'string' }
    },
    justification: { type: 'string', minLength: 5 },
    requiredApprovals: {
      type: 'array',
      items: { type: 'string' }
    },
    hasUnresolvedConflict: { type: 'boolean' }
  }
};

export const BUDGET_ESCALATION_OUTPUT_SCHEMA = {
  type: 'object',
  required: [
    'affectedMemberId',
    'affectedMemberName',
    'excessAmountInr',
    'triggeringItem',
    'personalizedMessage',
    'proposedAlternatives',
    'requiredApprovalAction',
    'canAutoApprove'
  ],
  additionalProperties: false,
  properties: {
    affectedMemberId: { type: 'string', minLength: 1 },
    affectedMemberName: { type: 'string', minLength: 1 },
    excessAmountInr: { type: 'integer', minimum: 1 },
    triggeringItem: { type: 'string', minLength: 1 },
    personalizedMessage: { type: 'string', minLength: 10 },
    proposedAlternatives: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['id', 'label', 'savingsOrDeltaInr', 'actionType'],
        additionalProperties: true,
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          savingsOrDeltaInr: { type: 'integer' },
          actionType: {
            type: 'string',
            enum: [
              'remove_optional_activity',
              'cheaper_accommodation',
              'change_transportation',
              'reallocate_shared_expense',
              'request_individual_approval'
            ]
          }
        }
      }
    },
    requiredApprovalAction: { type: 'string', minLength: 5 },
    canAutoApprove: { type: 'boolean', const: false }
  }
};

export const DISRUPTION_RECOVERY_OUTPUT_SCHEMA = {
  type: 'object',
  required: [
    'disruptionType',
    'affectedComponents',
    'severity',
    'recommendedOptionId',
    'recoveryOptions',
    'costImpactInr',
    'requiresHumanApproval',
    'escalationReason',
    'explanation'
  ],
  additionalProperties: false,
  properties: {
    disruptionType: { type: 'string', minLength: 1 },
    affectedComponents: {
      type: 'array',
      items: { type: 'string' }
    },
    severity: { type: 'string', enum: ['Low', 'Medium', 'High', 'Critical'] },
    recommendedOptionId: { type: 'string', minLength: 1 },
    recoveryOptions: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['id', 'title', 'costImpactInr', 'timeImpact', 'summary'],
        additionalProperties: true,
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          costImpactInr: { type: 'integer' },
          timeImpact: { type: 'string' },
          summary: { type: 'string' }
        }
      }
    },
    costImpactInr: { type: 'integer', minimum: 0 },
    requiresHumanApproval: { type: 'boolean' },
    escalationReason: { type: 'string' },
    explanation: { type: 'string', minLength: 10 }
  }
};

export const PREFERENCE_INTERPRETATION_OUTPUT_SCHEMA = {
  type: 'object',
  required: ['memberId', 'hardConstraints', 'softPreferences', 'budgetCeilingInr', 'summary'],
  additionalProperties: false,
  properties: {
    memberId: { type: 'string', minLength: 1 },
    hardConstraints: { type: 'array', items: { type: 'string' } },
    softPreferences: { type: 'array', items: { type: 'string' } },
    budgetCeilingInr: { type: 'integer', minimum: 0 },
    summary: { type: 'string', minLength: 5 }
  }
};

export const TASK_SCHEMAS = {
  date_synthesis: DATE_SYNTHESIS_OUTPUT_SCHEMA,
  budget_escalation: BUDGET_ESCALATION_OUTPUT_SCHEMA,
  disruption_recovery: DISRUPTION_RECOVERY_OUTPUT_SCHEMA,
  preference_interpretation: PREFERENCE_INTERPRETATION_OUTPUT_SCHEMA
};
