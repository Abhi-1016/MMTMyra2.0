// backend/validator.js - Ajv Schema + Deterministic Policy Validator
import Ajv from 'ajv';
import { AGENT_REQUEST_SCHEMA, TASK_SCHEMAS } from '../js/governance/schemas.js';
import {
  validateDateSynthesisOutput,
  validateBudgetEscalationOutput,
  validateDisruptionRecoveryOutput
} from '../js/governance/policy-engine.js';

const ajv = new Ajv({ allErrors: true, strict: false });

const validateAgentReq = ajv.compile(AGENT_REQUEST_SCHEMA);
const compiledTaskValidators = Object.fromEntries(
  Object.entries(TASK_SCHEMAS).map(([taskType, schema]) => [taskType, ajv.compile(schema)])
);

export function validateAgentRequestPayload(body) {
  const valid = validateAgentReq(body);
  if (!valid) {
    return {
      valid: false,
      errors: (validateAgentReq.errors || []).map(e => `${e.instancePath || '/'} ${e.message}`)
    };
  }
  return { valid: true, errors: [] };
}

export function validateTaskOutputWithAjvAndPolicy({ taskType, output, context = {} }) {
  const validator = compiledTaskValidators[taskType];
  if (!validator) {
    return { valid: false, stage: 'schema', errors: [`No Ajv schema for taskType: ${taskType}`] };
  }

  const schemaValid = validator(output);
  if (!schemaValid) {
    return {
      valid: false,
      stage: 'ajv_schema',
      errors: (validator.errors || []).map(e => `${e.instancePath || '/'} ${e.message}`)
    };
  }

  if (taskType === 'date_synthesis') {
    return validateDateSynthesisOutput({
      output,
      members: context.members || [],
      memberDateSelections: context.memberDateSelections || {},
      availableFlights: context.availableFlights || []
    });
  }

  if (taskType === 'budget_escalation') {
    return validateBudgetEscalationOutput({
      output,
      expectedMemberId: context.expectedMemberId,
      expectedExcessInr: context.expectedExcessInr,
      allowedAlternativeIds: context.allowedAlternativeIds || []
    });
  }

  if (taskType === 'disruption_recovery') {
    return validateDisruptionRecoveryOutput({
      output,
      allowedOptionIds: context.allowedOptionIds || []
    });
  }

  return { valid: true, stage: 'passed', errors: [], reason: 'Schema validated via Ajv' };
}
