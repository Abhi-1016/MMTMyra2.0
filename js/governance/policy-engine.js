// js/governance/policy-engine.js - Deterministic Policy & Guardrail Engine
// Principle: LLM proposes. Rules verify. Humans approve. System executes.

import { POLICY_CONFIG } from './policy-config.js';
import { TASK_SCHEMAS } from './schemas.js';

/**
 * Convert monetary input to exact integer INR (no floating-point currency drift).
 */
export function toIntegerInr(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.round(value);
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/[^0-9.-]/g, '');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) {
      return Math.round(parsed);
    }
  }
  return 0;
}

/**
 * Lightweight browser+Node compatible JSON schema check mirroring Ajv rules.
 * Backend additionally validates with Ajv before returning /agent responses.
 */
export function validateAgainstSchema(taskType, payload) {
  const schema = TASK_SCHEMAS[taskType];
  if (!schema) {
    return { valid: false, errors: [`Unknown taskType schema: ${taskType}`] };
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, errors: ['Payload must be a JSON object'] };
  }
  const errors = [];
  for (const key of schema.required || []) {
    if (payload[key] === undefined) {
      errors.push(`Missing required field: ${key}`);
    }
  }
  if (schema.additionalProperties === false) {
    const allowed = new Set(Object.keys(schema.properties || {}));
    for (const k of Object.keys(payload)) {
      if (!allowed.has(k)) {
        errors.push(`Unexpected field not in schema: ${k}`);
      }
    }
  }
  for (const [key, prop] of Object.entries(schema.properties || {})) {
    const val = payload[key];
    if (val === undefined) continue;
    const types = Array.isArray(prop.type) ? prop.type : [prop.type];
    const actualType = val === null ? 'null' : Array.isArray(val) ? 'array' : typeof val;
    if (prop.type && !types.includes(actualType)) {
      if (!(types.includes('integer') && typeof val === 'number' && Number.isInteger(val))) {
        errors.push(`Field "${key}" expected ${types.join('|')} but got ${actualType}`);
        continue;
      }
    }
    if (prop.type === 'integer' && (!Number.isInteger(val))) {
      errors.push(`Field "${key}" must be an integer`);
    }
    if (prop.minimum !== undefined && typeof val === 'number' && val < prop.minimum) {
      errors.push(`Field "${key}" must be >= ${prop.minimum}`);
    }
    if (prop.maximum !== undefined && typeof val === 'number' && val > prop.maximum) {
      errors.push(`Field "${key}" must be <= ${prop.maximum}`);
    }
    if (prop.minLength !== undefined && typeof val === 'string' && val.trim().length < prop.minLength) {
      errors.push(`Field "${key}" must have minLength ${prop.minLength}`);
    }
    if (prop.minItems !== undefined && Array.isArray(val) && val.length < prop.minItems) {
      errors.push(`Field "${key}" must have at least ${prop.minItems} items`);
    }
    if (prop.const !== undefined && val !== prop.const) {
      errors.push(`Field "${key}" must equal ${JSON.stringify(prop.const)}`);
    }
    if (prop.enum && !prop.enum.includes(val)) {
      errors.push(`Field "${key}" must be one of [${prop.enum.join(', ')}]`);
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Rule 1: Hard Constraints Override Majority Voting.
 */
export function validateRule1HardConstraints({ option = {}, members = [], voteCount = 0, totalMembers = 0 }) {
  const violations = [];
  const optionCost = toIntegerInr(option.costPerPerson || option.farePerPerson || option.estCostPerPerson || 0);
  const optionStartHour = option.departureHour !== undefined ? Number(option.departureHour) : null;
  const optionDurationDays = option.durationDays !== undefined ? Number(option.durationDays) : null;
  const requiresVeg = option.vegFriendly;

  for (const member of members) {
    const hardLimit = toIntegerInr(member.hardLimit || member.flexBudget || POLICY_CONFIG.defaultIndividualCapInr);
    if (optionCost > 0 && optionCost > hardLimit) {
      violations.push({
        memberId: member.id,
        memberName: member.name,
        type: 'HARD_BUDGET_LIMIT',
        detail: `Cost ₹${optionCost.toLocaleString()} exceeds ${member.name}'s hard limit ₹${hardLimit.toLocaleString()}`
      });
    }

    const constraints = Array.isArray(member.hardConstraints) ? member.hardConstraints : [];
    const constraintText = constraints.join(' ').toLowerCase();

    if (optionStartHour !== null && (constraintText.includes('11:30') || constraintText.includes('12:00') || constraintText.includes('after 12'))) {
      if (optionStartHour < 12) {
        violations.push({
          memberId: member.id,
          memberName: member.name,
          type: 'HARD_SCHEDULE_CONSTRAINT',
          detail: `Departure hour ${optionStartHour}:00 violates ${member.name}'s hard commitment (no travel before 12:00 PM)`
        });
      }
    }

    if (requiresVeg === false && (member.diet || '').toLowerCase().includes('veg')) {
      violations.push({
        memberId: member.id,
        memberName: member.name,
        type: 'HARD_DIETARY_CONSTRAINT',
        detail: `Option lacks verified vegetarian dining required by ${member.name}`
      });
    }

    if (optionDurationDays !== null && member.maxDurationDays && optionDurationDays > member.maxDurationDays) {
      violations.push({
        memberId: member.id,
        memberName: member.name,
        type: 'HARD_DURATION_CONSTRAINT',
        detail: `Trip duration (${optionDurationDays}d) exceeds ${member.name}'s max availability (${member.maxDurationDays}d)`
      });
    }

    if (option.requiresContinuousHikeKm && constraintText.includes('6km') && option.requiresContinuousHikeKm > 6) {
      violations.push({
        memberId: member.id,
        memberName: member.name,
        type: 'HARD_SAFETY_ACCESS_CONSTRAINT',
        detail: `Hike (${option.requiresContinuousHikeKm}km) violates ${member.name}'s hard mobility limit (<= 6km)`
      });
    }
  }

  const hasMajority = totalMembers > 0 && voteCount > totalMembers / 2;
  const blocked = violations.length > 0;

  return {
    valid: !blocked,
    rule: 'RULE_1_HARD_CONSTRAINTS_OVERRIDE_MAJORITY',
    hasMajority,
    overrodeMajority: blocked && hasMajority,
    violations,
    reason: blocked
      ? `Blocked: ${violations.map(v => v.detail).join('; ')}${hasMajority ? ' (Hard constraint overrode majority vote)' : ''}`
      : 'All individual hard constraints satisfied'
  };
}

/**
 * Rule 2: 72-Hour Plan Lock & Expiry Evaluation.
 */
export function evaluatePlanLockStatus({ planStartTimestamp, now = Date.now(), isManualLocked = false, pendingApprovals = [] }) {
  const startMs = typeof planStartTimestamp === 'number' ? planStartTimestamp : Date.parse(planStartTimestamp || Date.now());
  const deadlineMs = startMs + POLICY_CONFIG.planLockDurationMs;
  const remainingMs = Math.max(0, deadlineMs - now);
  const expired = remainingMs === 0;
  const locked = isManualLocked || expired;
  const unresolvedCount = pendingApprovals.length;

  return {
    planStartTimestamp: startMs,
    deadlineTimestamp: deadlineMs,
    remainingMs,
    remainingHours: Number((remainingMs / (60 * 60 * 1000)).toFixed(2)),
    expired,
    locked,
    lockStatus: expired && unresolvedCount > 0
      ? 'LOCKED_WITH_UNRESOLVED_APPROVALS'
      : expired
        ? 'LOCKED_DEADLINE_EXPIRED'
        : isManualLocked
          ? 'LOCKED_BY_ADMIN'
          : 'OPEN',
    unresolvedApprovals: pendingApprovals
  };
}

export function validateRule2PlanLock({ planStartTimestamp, now = Date.now(), isManualLocked = false, pendingApprovals = [], actionType = 'modify_itinerary', hasGovernanceOverride = false }) {
  const status = evaluatePlanLockStatus({ planStartTimestamp, now, isManualLocked, pendingApprovals });
  const mutatingActions = new Set(['modify_itinerary', 'swap_days', 'add_activity', 'change_dates', 'execute_booking', 'modify_budget']);

  if (status.locked && mutatingActions.has(actionType) && !hasGovernanceOverride) {
    return {
      valid: false,
      rule: 'RULE_2_72_HOUR_PLAN_LOCK',
      status,
      reason: status.lockStatus === 'LOCKED_WITH_UNRESOLVED_APPROVALS'
        ? `72-hour planning deadline expired with ${status.unresolvedApprovals.length} unresolved approval(s). Plan is locked; no automatic approval or modification permitted.`
        : 'Plan is locked after 72-hour deadline. Modifications require explicit governance override approval.'
    };
  }

  return { valid: true, rule: 'RULE_2_72_HOUR_PLAN_LOCK', status, reason: 'Plan open or action authorized' };
}

/**
 * Rule 3: Individual Spending Cap (Integer INR Arithmetic).
 */
export function validateRule3IndividualSpendingCap({
  members = [],
  walletAccounts = [],
  existingCommittedByMember = {},
  proposedIncrementalByMember = {},
  groupBudgetMaxInr = null
}) {
  const breaches = [];
  let totalGroupSpend = 0;
  let totalGroupCap = 0;
  const perMemberReport = [];

  for (const m of members) {
    const acct = walletAccounts.find(a => a.memberId === m.id);
    const hardCap = toIntegerInr(m.hardLimit || acct?.initialDeposit || POLICY_CONFIG.defaultIndividualCapInr);
    const existingSpent = toIntegerInr(existingCommittedByMember[m.id] ?? acct?.spent ?? 0);
    const incremental = toIntegerInr(proposedIncrementalByMember[m.id] ?? 0);
    const projectedSpend = existingSpent + incremental;
    const remaining = hardCap - projectedSpend;

    totalGroupSpend += projectedSpend;
    totalGroupCap += hardCap;

    const exceeded = projectedSpend > hardCap;
    const report = {
      memberId: m.id,
      memberName: m.name,
      hardCapInr: hardCap,
      existingSpentInr: existingSpent,
      incrementalSpendInr: incremental,
      projectedSpendInr: projectedSpend,
      remainingInr: remaining,
      exceeded
    };
    perMemberReport.push(report);

    if (exceeded) {
      breaches.push({
        ...report,
        excessInr: projectedSpend - hardCap
      });
    }
  }

  const groupCapEffective = groupBudgetMaxInr !== null
    ? toIntegerInr(groupBudgetMaxInr) * Math.max(1, members.length)
    : totalGroupCap;
  const groupWithinCap = totalGroupSpend <= groupCapEffective;

  return {
    valid: breaches.length === 0 && groupWithinCap,
    rule: 'RULE_3_INDIVIDUAL_SPENDING_CAP',
    totalGroupSpendInr: totalGroupSpend,
    groupCapInr: groupCapEffective,
    groupWithinCap,
    breaches,
    perMemberReport,
    reason: breaches.length > 0
      ? `Individual spending cap exceeded for ${breaches.map(b => `${b.memberName} (over by ₹${b.excessInr.toLocaleString()})`).join(', ')}`
      : !groupWithinCap
        ? `Total group spend ₹${totalGroupSpend.toLocaleString()} exceeds group cap ₹${groupCapEffective.toLocaleString()}`
        : 'All individual spending caps and group budget satisfied'
  };
}

/**
 * Rule 4: Financial Approval Threshold.
 */
export function validateRule4FinancialThreshold({ amountInr, changeType = 'spend', approvalRecord = null }) {
  const amt = toIntegerInr(amountInr);
  const threshold = changeType === 'refund'
    ? POLICY_CONFIG.refundApprovalThresholdInr
    : POLICY_CONFIG.financialApprovalThresholdInr;

  if (amt > threshold) {
    const requiredRole = changeType === 'refund' ? 'Operations' : 'Traveller / Operations';
    if (!approvalRecord || approvalRecord.decision !== 'Approved') {
      return {
        valid: false,
        rule: 'RULE_4_FINANCIAL_APPROVAL_THRESHOLD',
        requiresApproval: true,
        requiredRole,
        thresholdInr: threshold,
        amountInr: amt,
        reason: `Amount ₹${amt.toLocaleString()} exceeds ₹${threshold.toLocaleString()} ${changeType} threshold; ${requiredRole} approval required.`
      };
    }
    if (changeType === 'refund' && !['Operations', 'Admin & Operations'].includes(approvalRecord.role)) {
      return {
        valid: false,
        rule: 'RULE_4_FINANCIAL_APPROVAL_THRESHOLD',
        requiresApproval: true,
        requiredRole: 'Operations',
        thresholdInr: threshold,
        amountInr: amt,
        reason: `Refund ₹${amt.toLocaleString()} exceeds ₹${threshold.toLocaleString()}; requires Operations role approval (got ${approvalRecord.role}).`
      };
    }
  }

  return {
    valid: true,
    rule: 'RULE_4_FINANCIAL_APPROVAL_THRESHOLD',
    requiresApproval: amt > threshold,
    thresholdInr: threshold,
    amountInr: amt,
    reason: 'Financial threshold check passed'
  };
}

/**
 * Rule 5: Booking Dependency Enforcement.
 * Flights MUST be booked before accommodation (hotel) booking can execute.
 */
export function validateRule5BookingDependency({ targetStage, state }) {
  if (targetStage === 'hotel') {
    if (!state.isFlightBooked) {
      return {
        valid: false,
        rule: 'RULE_5_BOOKING_DEPENDENCY',
        missingPrerequisite: 'flight',
        reason: 'Booking dependency blocked: Flights must be booked in the sandbox before executing accommodation booking.'
      };
    }
  }
  if (targetStage === 'cab') {
    const hasHotels = state.isHotelBooked || Object.keys(state.bookedHotelsByLocation || {}).length > 0;
    if (!hasHotels && !state.isFlightBooked) {
      return {
        valid: false,
        rule: 'RULE_5_BOOKING_DEPENDENCY',
        missingPrerequisite: 'flight_or_hotel',
        reason: 'Booking dependency blocked: Transit or accommodation must be booked before sightseeing cab booking.'
      };
    }
  }
  return { valid: true, rule: 'RULE_5_BOOKING_DEPENDENCY', reason: 'All booking prerequisites satisfied' };
}

/**
 * Kill Switch Enforcement.
 */
export function validateKillSwitch({ killSwitchActive = false, actionType = 'booking' }) {
  const autonomousActions = new Set([
    'booking',
    'payment_commitment',
    'itinerary_modification',
    'pending_execution',
    'refund_execution'
  ]);
  if (killSwitchActive && autonomousActions.has(actionType)) {
    return {
      valid: false,
      rule: 'KILL_SWITCH_ACTIVE',
      reason: 'System autonomous execution is PAUSED by Administrator kill switch. Read-only monitoring remains available.'
    };
  }
  return { valid: true, rule: 'KILL_SWITCH_ACTIVE', reason: 'Autonomous execution enabled' };
}

/**
 * Decision Rights & Approval Version Validation (Section 7).
 */
export function validateProposalApproval({
  approvalRecord,
  currentProposalVersion,
  requiredScope = 'individual_owner',
  targetMemberId = null,
  expectedAmountInr = null
}) {
  if (!approvalRecord) {
    return { valid: false, reason: 'Missing human approval record' };
  }
  if (!approvalRecord.actorId || !approvalRecord.role || !approvalRecord.timestamp) {
    return { valid: false, reason: 'Approval record incomplete (must include actorId, role, and timestamp)' };
  }
  if (approvalRecord.decision !== 'Approved') {
    return { valid: false, reason: `Approval status is "${approvalRecord.decision}", not "Approved"` };
  }
  if (approvalRecord.actorType === 'agent' || approvalRecord.isAI) {
    return { valid: false, reason: 'Policy violation: Agents cannot impersonate human approvers' };
  }
  if (requiredScope === 'individual_owner' && targetMemberId && approvalRecord.actorId !== targetMemberId) {
    return {
      valid: false,
      reason: `Decision rights violation: Actor ${approvalRecord.actorId} (${approvalRecord.role}) cannot approve ${targetMemberId}'s individual payment share.`
    };
  }
  if (requiredScope === 'admin' && approvalRecord.role !== 'Trip Admin' && approvalRecord.role !== 'Admin') {
    return {
      valid: false,
      reason: `Decision rights violation: Action requires Trip Admin approval (got ${approvalRecord.role}).`
    };
  }
  if (currentProposalVersion !== undefined && approvalRecord.proposalVersion !== currentProposalVersion) {
    return {
      valid: false,
      reason: `Stale approval invalidated: Approved proposal v${approvalRecord.proposalVersion}, current proposal is v${currentProposalVersion}. Fresh human approval required.`
    };
  }
  if (expectedAmountInr !== null && approvalRecord.approvedAmountInr !== undefined && toIntegerInr(approvalRecord.approvedAmountInr) !== toIntegerInr(expectedAmountInr)) {
    return {
      valid: false,
      reason: `Approval invalidated: Approved amount ₹${toIntegerInr(approvalRecord.approvedAmountInr)} differs from current amount ₹${toIntegerInr(expectedAmountInr)}.`
    };
  }
  return { valid: true, reason: 'Human approval verified' };
}

/**
 * Rule 6: Semantic & State Validation for Scheduler Date Synthesis Output.
 */
export function validateDateSynthesisOutput({ output, members = [], memberDateSelections = {}, availableFlights = [] }) {
  const schemaRes = validateAgainstSchema('date_synthesis', output);
  if (!schemaRes.valid) {
    return { valid: false, stage: 'schema', errors: schemaRes.errors, reason: schemaRes.errors.join('; ') };
  }

  const errors = [];

  // Check flight ID is NOT hallucinated if provided
  if (output.recommendedFlightId) {
    const flightExists = availableFlights.some(f => f.id === output.recommendedFlightId || f.flightNo === output.recommendedFlightId);
    if (!flightExists) {
      errors.push(`Hallucinated flight reference "${output.recommendedFlightId}" not found in supplied flight dataset`);
    }
  }

  // If proposed dates are provided (no unresolved conflict), verify every member is available on those dates
  if (output.proposedStartDate && output.proposedEndDate && !output.hasUnresolvedConflict) {
    const start = Date.parse(output.proposedStartDate);
    const end = Date.parse(output.proposedEndDate);
    if (Number.isNaN(start) || Number.isNaN(end) || end < start) {
      errors.push(`Invalid date range: ${output.proposedStartDate} to ${output.proposedEndDate}`);
    } else {
      // Enumerate dates in range and verify against memberDateSelections
      const cur = new Date(start);
      const endDate = new Date(end);
      const rangeKeys = [];
      while (cur <= endDate && rangeKeys.length <= 31) {
        rangeKeys.push(cur.toISOString().slice(0, 10));
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
      if (output.tripDurationDays > 0 && Math.abs(rangeKeys.length - output.tripDurationDays) > 1) {
        errors.push(`Contradictory tripDurationDays (${output.tripDurationDays}) for range ${output.proposedStartDate}..${output.proposedEndDate}`);
      }
      for (const m of members) {
        const avail = memberDateSelections[m.id] || [];
        if (avail.length > 0) {
          const missing = rangeKeys.filter(dk => !avail.includes(dk));
          if (missing.length > 0) {
            errors.push(`${m.name} is unavailable on ${missing.join(', ')}`);
          }
        }
      }
    }
  }

  // Validate hard constraints against recommended flight if present
  if (output.recommendedFlightId && availableFlights.length > 0) {
    const fl = availableFlights.find(f => f.id === output.recommendedFlightId || f.flightNo === output.recommendedFlightId);
    if (fl) {
      const rule1 = validateRule1HardConstraints({ option: fl, members });
      if (!rule1.valid) {
        errors.push(rule1.reason);
      }
    }
  }

  return {
    valid: errors.length === 0,
    stage: errors.length === 0 ? 'passed' : 'semantic_policy',
    errors,
    reason: errors.length === 0 ? 'Date synthesis output validated against schema and policy rules' : errors.join('; ')
  };
}

/**
 * Rule 6: Semantic & Policy Validation for Budget Escalation Output.
 */
export function validateBudgetEscalationOutput({ output, expectedMemberId, expectedExcessInr, allowedAlternativeIds = [] }) {
  const schemaRes = validateAgainstSchema('budget_escalation', output);
  if (!schemaRes.valid) {
    return { valid: false, stage: 'schema', errors: schemaRes.errors, reason: schemaRes.errors.join('; ') };
  }

  const errors = [];
  if (expectedMemberId && output.affectedMemberId !== expectedMemberId) {
    errors.push(`Affected member mismatch: expected ${expectedMemberId}, got ${output.affectedMemberId}`);
  }
  if (expectedExcessInr !== undefined && toIntegerInr(output.excessAmountInr) !== toIntegerInr(expectedExcessInr)) {
    errors.push(`Monetary calculation mismatch: deterministic excess is ₹${toIntegerInr(expectedExcessInr)}, model returned ₹${output.excessAmountInr}`);
  }
  if (output.canAutoApprove !== false) {
    errors.push('Policy violation: LLM cannot authorize or auto-approve spending limit increases');
  }
  if (allowedAlternativeIds.length > 0) {
    for (const alt of output.proposedAlternatives || []) {
      if (alt.actionType !== 'request_individual_approval' && !allowedAlternativeIds.includes(alt.id) && !alt.id.startsWith('alt-')) {
        errors.push(`Unverified alternative reference: ${alt.id}`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    stage: errors.length === 0 ? 'passed' : 'semantic_policy',
    errors,
    reason: errors.length === 0 ? 'Budget escalation output validated' : errors.join('; ')
  };
}

/**
 * Rule 6: Semantic & Policy Validation for Disruption Recovery Output.
 */
export function validateDisruptionRecoveryOutput({ output, allowedOptionIds = [] }) {
  const schemaRes = validateAgainstSchema('disruption_recovery', output);
  if (!schemaRes.valid) {
    return { valid: false, stage: 'schema', errors: schemaRes.errors, reason: schemaRes.errors.join('; ') };
  }
  const errors = [];
  if (allowedOptionIds.length > 0 && !allowedOptionIds.includes(output.recommendedOptionId)) {
    errors.push(`Hallucinated recovery option ID: ${output.recommendedOptionId}`);
  }
  if (toIntegerInr(output.costImpactInr) > POLICY_CONFIG.financialApprovalThresholdInr && !output.requiresHumanApproval) {
    errors.push(`Cost impact ₹${output.costImpactInr} exceeds threshold ₹${POLICY_CONFIG.financialApprovalThresholdInr}; requiresHumanApproval must be true`);
  }
  return {
    valid: errors.length === 0,
    stage: errors.length === 0 ? 'passed' : 'semantic_policy',
    errors,
    reason: errors.length === 0 ? 'Disruption recovery output validated' : errors.join('; ')
  };
}
