// backend/agent-handler.js - Server-Side /agent Handler with Ajv + Policy Validation & Prompt Logging
import { AGENT_SPECS } from '../js/agents/agent-specs.js';
import { getPublicLlmStatus } from './env.js';
import { invokeLlm } from './llm-provider.js';
import { validateAgentRequestPayload, validateTaskOutputWithAjvAndPolicy } from './validator.js';
import { appendInteractionLog, appendAuditLog } from './logger.js';
import { toIntegerInr } from '../js/governance/policy-engine.js';
import { governanceStore } from './governance-store.js';

/**
 * Deterministic fallback builder used ONLY when LLM is unavailable, fails, or returns invalid output.
 * Always explicitly tagged as deterministic_fallback (never presented as live LLM output).
 */
export function buildDeterministicFallback(taskType, body) {
  const tripCtx = body.tripContext || {};
  const prefs = body.travellerPreferences || [];
  const budget = body.budgetConstraints || {};
  const cur = body.currentState || {};

  if (taskType === 'date_synthesis') {
    const memberSelections = cur.memberDateSelections || {};
    const memberIds = Object.keys(memberSelections);
    let common = memberIds.length > 0 ? [...(memberSelections[memberIds[0]] || [])] : [];
    for (let i = 1; i < memberIds.length; i++) {
      const set = new Set(memberSelections[memberIds[i]] || []);
      common = common.filter(d => set.has(d));
    }
    common.sort();

    // Pick longest contiguous block of dates
    let bestBlock = [];
    let currentBlock = [];
    for (const d of common) {
      if (currentBlock.length === 0) {
        currentBlock = [d];
      } else {
        const prevMs = Date.parse(currentBlock[currentBlock.length - 1]);
        const curMs = Date.parse(d);
        if ((curMs - prevMs) <= 86400000 * 1.5) {
          currentBlock.push(d);
        } else {
          if (currentBlock.length > bestBlock.length) bestBlock = currentBlock;
          currentBlock = [d];
        }
      }
    }
    if (currentBlock.length > bestBlock.length) bestBlock = currentBlock;

    const flights = cur.availableFlights || [];
    const hardTimeConstraint = prefs.some(p =>
      (p.hardConstraints || []).some(c => c.toLowerCase().includes('11:30') || c.toLowerCase().includes('12:00'))
    );
    const validFlights = flights.filter(f => {
      if (!hardTimeConstraint) return true;
      const depHour = f.departureHour ?? (String(f.outboundTimes || '').includes('12:') || String(f.outboundTimes || '').includes('14:') || String(f.outboundTimes || '').includes('01:') ? 12 : 7);
      return depHour >= 12;
    });
    const bestFlight = validFlights[0] || flights[0] || null;

    if (bestBlock.length < 3) {
      return {
        proposedStartDate: null,
        proposedEndDate: null,
        tripDurationDays: 0,
        recommendedFlightId: null,
        feasibleAlternativeDates: common.slice(0, 2).map(d => ({ startDate: d, endDate: d, overlapCount: memberIds.length, note: 'Single common day only' })),
        conflictsIdentified: ['Fewer than 3 contiguous common dates available across all travellers.'],
        affectedTravellers: prefs.map(p => p.name),
        tradeOffs: ['Cannot lock multi-day itinerary without extending member availability.'],
        justification: 'Deterministic overlap check found an unresolved schedule conflict (<3 contiguous common days).',
        requiredApprovals: ['Travellers must update calendar availability before Admin date approval.'],
        hasUnresolvedConflict: true
      };
    }

    return {
      proposedStartDate: bestBlock[0],
      proposedEndDate: bestBlock[bestBlock.length - 1],
      tripDurationDays: bestBlock.length,
      recommendedFlightId: bestFlight ? bestFlight.id : null,
      feasibleAlternativeDates: [
        {
          startDate: bestBlock[0],
          endDate: bestBlock[bestBlock.length - 1],
          overlapCount: memberIds.length,
          note: '100% calendar overlap'
        }
      ],
      conflictsIdentified: hardTimeConstraint ? ['Morning departures before 12:00 PM excluded by member work constraint'] : [],
      affectedTravellers: prefs.filter(p => (p.hardConstraints || []).length > 0).map(p => p.name),
      tradeOffs: ['Afternoon flights avoid work call clashes while preserving full common window'],
      justification: `Deterministic intersection across ${memberIds.length} member calendars yielded ${bestBlock[0]} to ${bestBlock[bestBlock.length - 1]} (${bestBlock.length} days).`,
      requiredApprovals: ['Trip Admin approval required to lock travel dates'],
      hasUnresolvedConflict: false
    };
  }

  if (taskType === 'budget_escalation') {
    const memberId = budget.affectedMemberId || 'user-1';
    const memberName = budget.affectedMemberName || 'Traveller';
    const excess = Math.max(1, toIntegerInr(budget.excessAmountInr || 1500));
    const item = budget.triggeringItem || 'Proposed trip item';
    const alts = Array.isArray(budget.availableAlternatives) && budget.availableAlternatives.length > 0
      ? budget.availableAlternatives
      : [{ id: 'alt-request-approval', label: `Request ${memberName} approval for +₹${excess.toLocaleString()}`, savingsOrDeltaInr: excess, actionType: 'request_individual_approval' }];

    return {
      affectedMemberId: memberId,
      affectedMemberName: memberName,
      excessAmountInr: excess,
      triggeringItem: item,
      personalizedMessage: `[Deterministic Fallback] ${memberName}, adding "${item}" exceeds your individual spending cap by ₹${excess.toLocaleString()}. Please review the alternatives or explicitly approve the additional spend.`,
      proposedAlternatives: alts,
      requiredApprovalAction: `${memberName} must explicitly approve +₹${excess.toLocaleString()} or select a lower-cost alternative.`,
      canAutoApprove: false
    };
  }

  if (taskType === 'disruption_recovery') {
    const options = cur.recoveryOptions || [];
    const firstOpt = options[0] || { id: 'replan_min_disrupt', title: 'Minimal Disruption Replan', costImpactInr: 0, timeImpact: '+1h', summary: 'Adjust downstream pickups' };
    const costImpact = toIntegerInr(firstOpt.costImpactInr || 0);
    return {
      disruptionType: cur.disruptionType || 'flight_delay',
      affectedComponents: cur.affectedComponents || ['Airport transfer', 'Day 1 check-in'],
      severity: 'Medium',
      recommendedOptionId: firstOpt.id,
      recoveryOptions: options.length > 0 ? options : [firstOpt],
      costImpactInr: costImpact,
      requiresHumanApproval: costImpact > 2500 || cur.scope === 'group',
      escalationReason: cur.scope === 'group' ? 'Group-wide schedule impact requires Admin approval' : 'Policy threshold verification',
      explanation: `[Deterministic Fallback] Recommended "${firstOpt.title}" to contain downstream itinerary disruption.`
    };
  }

  return {
    memberId: cur.memberId || 'user-1',
    hardConstraints: [],
    softPreferences: [],
    budgetCeilingInr: toIntegerInr(budget.hardLimitInr || 28000),
    summary: 'Deterministic preference summary.'
  };
}

function buildUserPrompt(taskType, body) {
  return JSON.stringify({
    instruction: `Perform task "${taskType}" strictly following your system rules and JSON schema. Ground every flight ID, date, amount, and alternative ONLY in the supplied context.`,
    tripContext: body.tripContext || {},
    travellerPreferences: body.travellerPreferences || [],
    budgetConstraints: body.budgetConstraints || {},
    currentState: body.currentState || {}
  }, null, 2);
}

function buildValidationContext(taskType, body) {
  const cur = body.currentState || {};
  const budget = body.budgetConstraints || {};
  return {
    members: body.travellerPreferences || [],
    memberDateSelections: cur.memberDateSelections || {},
    availableFlights: cur.availableFlights || [],
    expectedMemberId: budget.affectedMemberId,
    expectedExcessInr: budget.excessAmountInr,
    allowedAlternativeIds: (budget.availableAlternatives || []).map(a => a.id),
    allowedOptionIds: (cur.recoveryOptions || []).map(o => o.id)
  };
}

export async function handleAgentRequest(body, { llmCaller = invokeLlm, llmConfigOverride = null } = {}) {
  const reqValidation = validateAgentRequestPayload(body);
  if (!reqValidation.valid) {
    return {
      statusCode: 400,
      payload: {
        agentName: body?.agentName || 'Unknown',
        taskType: body?.taskType || 'Unknown',
        proposedAction: 'REJECT_REQUEST',
        structuredOutput: null,
        explanation: `Invalid /agent request payload: ${reqValidation.errors.join('; ')}`,
        validationStatus: 'VALIDATION_FAILED',
        executionSource: 'deterministic_rule',
        timestamp: new Date().toISOString(),
        correlationId: body?.correlationId || `corr-${Date.now()}`
      }
    };
  }

  const { agentName, taskType, correlationId } = body;
  const spec = AGENT_SPECS[agentName];
  if (!spec || !spec.systemPrompt) {
    return {
      statusCode: 400,
      payload: {
        agentName,
        taskType,
        proposedAction: 'UNSUPPORTED_AGENT_TASK',
        structuredOutput: null,
        explanation: `Agent "${agentName}" is deterministic or does not define an LLM prompt for "${taskType}".`,
        validationStatus: 'VALIDATION_FAILED',
        executionSource: 'deterministic_rule',
        timestamp: new Date().toISOString(),
        correlationId
      }
    };
  }

  const systemPrompt = spec.systemPrompt;
  const userPrompt = buildUserPrompt(taskType, body);
  const valContext = buildValidationContext(taskType, body);
  const llmStatus = getPublicLlmStatus();

  let rawModelOutput = null;
  let validatedOutput = null;
  let validationResult = null;
  let usage = null;
  let providerUsed = llmStatus.provider;
  let modelUsed = llmStatus.model;
  let errorDetail = null;
  let executionSource = 'live_llm';
  let validationStatus = 'VALIDATED';

  try {
    const llmResp = await llmCaller({
      systemPrompt,
      userPrompt,
      overrideConfig: llmConfigOverride
    });

    providerUsed = llmResp.provider || providerUsed;
    modelUsed = llmResp.model || modelUsed;
    rawModelOutput = llmResp.rawText;
    usage = llmResp.usage || null;

    validationResult = validateTaskOutputWithAjvAndPolicy({
      taskType,
      output: llmResp.parsedJson,
      context: valContext
    });

    if (validationResult.valid) {
      validatedOutput = llmResp.parsedJson;
      validationStatus = 'VALIDATED';
    } else {
      errorDetail = `LLM output rejected by rule engine (${validationResult.stage}): ${validationResult.reason || (validationResult.errors || []).join('; ')}`;
      validatedOutput = buildDeterministicFallback(taskType, body);
      validationStatus = 'FALLBACK_DETERMINISTIC';
      executionSource = 'deterministic_fallback';
      governanceStore.state.metrics.auditErrors += 1;
    }
  } catch (err) {
    errorDetail = err.message || 'LLM call failed';
    validatedOutput = buildDeterministicFallback(taskType, body);
    validationStatus = err.code === 'NO_API_KEY' ? 'FALLBACK_DETERMINISTIC' : 'API_ERROR_FALLBACK';
    executionSource = 'deterministic_fallback';
    if (err.code !== 'NO_API_KEY') {
      governanceStore.state.metrics.auditErrors += 1;
    }
  }

  governanceStore.state.metrics.totalAuditEvents += 1;
  governanceStore.saveToDisk();

  appendInteractionLog({
    correlationId,
    agentName,
    taskType,
    provider: providerUsed,
    model: modelUsed,
    systemInstructions: systemPrompt,
    userPrompt,
    structuredContext: {
      tripContext: body.tripContext || {},
      budgetConstraints: body.budgetConstraints || {}
    },
    rawModelOutput,
    validatedStructuredOutput: validatedOutput,
    validationResult: validationResult || { valid: false, reason: errorDetail },
    validationStatus,
    executionSource,
    error: errorDetail,
    tokenUsage: usage
  });

  appendAuditLog({
    eventType: executionSource === 'live_llm' ? 'AGENT_LLM_PROPOSAL' : 'AGENT_FALLBACK_PROPOSAL',
    correlationId,
    agentName,
    taskType,
    executionSource,
    validationStatus,
    error: errorDetail
  });

  const proposedActionMap = {
    date_synthesis: validatedOutput?.hasUnresolvedConflict ? 'ESCALATE_DATE_CONFLICT' : 'PROPOSE_TRAVEL_DATES',
    budget_escalation: 'ESCALATE_INDIVIDUAL_BUDGET',
    disruption_recovery: 'PROPOSE_DISRUPTION_RECOVERY',
    preference_interpretation: 'UPDATE_MEMBER_CONSTRAINTS'
  };

  const explanation = executionSource === 'live_llm'
    ? (validatedOutput.justification || validatedOutput.personalizedMessage || validatedOutput.explanation || validatedOutput.summary || 'Proposal validated.')
    : `Deterministic fallback (${errorDetail || 'LLM unavailable'}): ${validatedOutput.justification || validatedOutput.personalizedMessage || validatedOutput.explanation || validatedOutput.summary || 'Fallback proposal generated.'}`;

  return {
    statusCode: 200,
    payload: {
      agentName,
      taskType,
      proposedAction: proposedActionMap[taskType] || 'PROPOSE_ACTION',
      structuredOutput: validatedOutput,
      explanation,
      validationStatus,
      validationDetails: validationResult,
      executionSource,
      fallbackReason: errorDetail,
      provider: providerUsed,
      model: modelUsed,
      usage,
      timestamp: new Date().toISOString(),
      correlationId
    }
  };
}
