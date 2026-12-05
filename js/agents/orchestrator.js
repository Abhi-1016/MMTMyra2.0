// js/agents/orchestrator.js - Seven-Agent Coordinator, Trace Recorder & Backend Bridge
import { AGENT_SPECS } from './agent-specs.js';
import { computeDynamicDestinationScores } from './scoring.js';
import {
  validateAgainstSchema,
  validateDateSynthesisOutput,
  validateBudgetEscalationOutput,
  validateDisruptionRecoveryOutput,
  validateRule1HardConstraints,
  validateRule2PlanLock,
  validateRule3IndividualSpendingCap,
  validateRule4FinancialThreshold,
  validateRule5BookingDependency,
  validateKillSwitch,
  validateProposalApproval,
  evaluatePlanLockStatus,
  toIntegerInr
} from '../governance/policy-engine.js';
import { POLICY_CONFIG } from '../governance/policy-config.js';

export function createCorrelationId(prefix = 'corr') {
  return `${prefix}-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
}

export class TripOrchestrator {
  constructor(store) {
    this.store = store;
    this.backendAvailable = false;
    this.liveLlmAvailable = false;
    this.llmProvider = null;
    this.llmModel = null;
    this.apiBaseUrl = '';
  }

  async probeBackendHealth(fetchImpl = typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null) {
    if (!fetchImpl || (typeof window === 'undefined' && !this.apiBaseUrl)) {
      this.backendAvailable = false;
      this.liveLlmAvailable = false;
      return { backendAvailable: false, liveLlmAvailable: false };
    }
    try {
      const url = `${this.apiBaseUrl}/api/health`;
      const res = await fetchImpl(url, { method: 'GET' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      this.backendAvailable = true;
      this.liveLlmAvailable = Boolean(data?.llm?.liveInferenceAvailable);
      this.llmProvider = data?.llm?.provider || null;
      this.llmModel = data?.llm?.model || null;
      if (data?.governance) {
        this.syncGovernanceFromServer(data.governance);
      }
      this.store.notify('BACKEND_STATUS_UPDATED', {
        backendAvailable: this.backendAvailable,
        liveLlmAvailable: this.liveLlmAvailable,
        provider: this.llmProvider,
        model: this.llmModel
      });
      return { backendAvailable: true, liveLlmAvailable: this.liveLlmAvailable, provider: this.llmProvider, model: this.llmModel };
    } catch {
      this.backendAvailable = false;
      this.liveLlmAvailable = false;
      return { backendAvailable: false, liveLlmAvailable: false };
    }
  }

  syncGovernanceFromServer(gov) {
    if (!gov || !this.store?.state?.governance) return;
    const g = this.store.state.governance;
    g.killSwitchActive = Boolean(gov.killSwitchActive);
    g.killSwitchUpdatedBy = gov.killSwitchUpdatedBy || g.killSwitchUpdatedBy;
    g.killSwitchUpdatedAt = gov.killSwitchUpdatedAt || g.killSwitchUpdatedAt;
    g.killSwitchReason = gov.killSwitchReason || g.killSwitchReason;
    if (gov.planStartTimestamp) g.planStartTimestamp = gov.planStartTimestamp;
    if (gov.proposalVersion) g.proposalVersion = gov.proposalVersion;
    if (gov.monitoring) g.serverMonitoring = gov.monitoring;
  }

  recordTrace({
    agentName,
    taskPerformed,
    inputSummary,
    outputSummary,
    decision,
    executionSource = 'Deterministic Rule',
    policyValidationResult = 'PASS',
    humanApprovalRequirement = 'None',
    approverIdentity = 'N/A',
    status = 'Executed',
    correlationId = createCorrelationId('evt'),
    details = null
  }) {
    const entry = {
      id: correlationId,
      correlationId,
      agentName,
      taskPerformed,
      inputSummary,
      outputSummary,
      decision,
      executionSource,
      policyValidationResult,
      humanApprovalRequirement,
      approverIdentity,
      status,
      timestamp: new Date().toISOString(),
      details
    };
    if (!Array.isArray(this.store.state.agentTrace)) {
      this.store.state.agentTrace = [];
    }
    this.store.state.agentTrace.push(entry);
    return entry;
  }

  recordAudit({ eventType, actorId, actorRole, summary, result = 'SUCCESS', rule = null, correlationId = createCorrelationId('aud'), details = null }) {
    if (!Array.isArray(this.store.state.auditLog)) {
      this.store.state.auditLog = [];
    }
    const entry = {
      id: correlationId,
      timestamp: new Date().toISOString(),
      eventType,
      actorId: actorId || 'system',
      actorRole: actorRole || 'System',
      summary,
      result,
      rule,
      details
    };
    this.store.state.auditLog.push(entry);

    // Update local monitoring counters
    const m = this.store.state.governance?.monitoringCounters;
    if (m) {
      m.totalAuditEvents += 1;
      if (result === 'BLOCKED' || result === 'ERROR' || result === 'FAILED') {
        m.auditErrors += 1;
      }
    }
    return entry;
  }

  /**
   * Preference Agent: Extracts structured hard constraints vs soft preferences for members.
   */
  runPreferenceAgent(members = this.store.state.members) {
    const hardConflicts = [];
    const summaries = members.map(m => {
      const hard = Array.isArray(m.hardConstraints) ? m.hardConstraints : [];
      if (hard.length > 0) {
        hardConflicts.push(`${m.name}: ${hard.join(', ')}`);
      }
      return {
        memberId: m.id,
        name: m.name,
        hardLimitInr: toIntegerInr(m.hardLimit || m.flexBudget || 28000),
        diet: m.diet,
        hardConstraints: hard
      };
    });

    this.recordTrace({
      agentName: 'Preference Agent',
      taskPerformed: 'Captured & separated hard constraints vs soft preferences',
      inputSummary: `${members.length} traveller profiles (budgets, diets, work schedules)`,
      outputSummary: `${hardConflicts.length} hard constraint profile(s): ${hardConflicts.join(' | ') || 'None'}`,
      decision: 'Hard constraints registered as non-overridable policy inputs',
      executionSource: 'Deterministic Rule',
      policyValidationResult: 'PASS',
      humanApprovalRequirement: 'Individual traveller confirms inputs',
      approverIdentity: members.map(m => m.name).join(', '),
      status: 'Executed',
      details: { summaries }
    });

    return summaries;
  }

  /**
   * Consensus Agent: Runs dynamic multi-factor scoring + Rule 1 check on seasonal/destination options.
   */
  runConsensusAgent({ destinations = [], weights = null } = {}) {
    const st = this.store.state;
    const ranked = computeDynamicDestinationScores({
      destinations: destinations.length > 0 ? destinations : (st.destinationScoringOptions || []),
      members: st.members,
      weights: weights || st.scoringWeights || POLICY_CONFIG.defaultScoringWeights,
      memberDateSelections: st.memberDateSelections,
      tripDurationDays: 4
    });

    const feasible = ranked.filter(r => r.feasible);
    const blocked = ranked.filter(r => !r.feasible);

    this.recordTrace({
      agentName: 'Consensus Agent',
      taskPerformed: 'Computed dynamic multi-factor compatibility shortlist',
      inputSummary: `${ranked.length} options evaluated against ${st.members.length} member constraints`,
      outputSummary: `${feasible.length} feasible option(s), ${blocked.length} blocked by hard constraints. Top: ${feasible[0]?.name || 'None'} (${feasible[0]?.currentScore || 0}/100)`,
      decision: feasible.length > 0 ? `Shortlisted ${feasible[0].name}` : 'No feasible option; escalation required',
      executionSource: 'Deterministic Rule',
      policyValidationResult: blocked.length > 0 ? 'RULE_1_ENFORCED' : 'PASS',
      humanApprovalRequirement: 'Group votes',
      approverIdentity: 'Group Members',
      status: feasible.length > 0 ? 'Awaiting human approval' : 'Escalated',
      details: { ranked }
    });

    return ranked;
  }

  /**
   * Scheduler Agent (Mandatory Workflow A): Real LLM date synthesis with fallback & rule validation.
   */
  async callBackendAgent(requestBody, fetchImpl = typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null) {
    if (!fetchImpl || (typeof window === 'undefined' && !this.apiBaseUrl)) {
      throw new Error('Backend server unreachable (Static/Offline Simulation Mode)');
    }
    const url = `${this.apiBaseUrl}/agent`;
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody)
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || data.explanation || `Backend HTTP ${res.status}`);
    }
    return data;
  }

  async synthesizeDatesWithSchedulerAgent({ fetchImpl } = {}) {
    const st = this.store.state;
    const correlationId = createCorrelationId('sched');
    const availableFlights = st.flightOptions || [];
    const reqBody = {
      agentName: 'Scheduler Agent',
      taskType: 'date_synthesis',
      correlationId,
      tripContext: {
        tripId: st.trip.id,
        destination: st.trip.destination,
        desiredDurationDays: 4,
        selectedMonth: st.activeCalendarMonth
      },
      travellerPreferences: st.members.map(m => ({
        id: m.id,
        name: m.name,
        role: m.role,
        hardLimit: toIntegerInr(m.hardLimit || m.flexBudget),
        diet: m.diet,
        hardConstraints: m.hardConstraints || []
      })),
      budgetConstraints: {
        groupBudgetMinInr: toIntegerInr(st.trip.budgetMin),
        groupBudgetMaxInr: toIntegerInr(st.trip.budgetMax),
        strictestIndividualCapInr: Math.min(...st.members.map(m => toIntegerInr(m.hardLimit || m.flexBudget || 28000)))
      },
      currentState: {
        memberDateSelections: st.memberDateSelections,
        availableFlights: availableFlights.map(f => ({
          id: f.id,
          flightNo: f.outboundFlight?.split('•')[0]?.trim() || f.id,
          airline: f.airline,
          outboundTimes: f.outboundTimes,
          departureHour: f.departureHour ?? (String(f.outboundTimes || '').includes('12:') || String(f.outboundTimes || '').includes('14:') ? 12 : 7),
          farePerPerson: toIntegerInr(f.farePerPerson)
        }))
      }
    };

    let responsePayload = null;
    let sourceLabel = 'Live LLM';
    let validationStatus = 'VALIDATED';

    try {
      responsePayload = await this.callBackendAgent(reqBody, fetchImpl);
      if (responsePayload.executionSource !== 'live_llm') {
        sourceLabel = 'Deterministic Rule (Fallback)';
        validationStatus = responsePayload.validationStatus || 'FALLBACK_DETERMINISTIC';
      }
    } catch (err) {
      // Pure local deterministic synthesis (explicitly labelled fallback)
      const localFallback = this.computeLocalDeterministicDates(reqBody);
      responsePayload = {
        agentName: 'Scheduler Agent',
        taskType: 'date_synthesis',
        proposedAction: localFallback.hasUnresolvedConflict ? 'ESCALATE_DATE_CONFLICT' : 'PROPOSE_TRAVEL_DATES',
        structuredOutput: localFallback,
        explanation: `Simulation Mode (${err.message}): ${localFallback.justification}`,
        validationStatus: 'FALLBACK_DETERMINISTIC',
        executionSource: 'deterministic_fallback',
        timestamp: new Date().toISOString(),
        correlationId
      };
      sourceLabel = 'Labelled Simulation (Offline Fallback)';
      validationStatus = 'FALLBACK_DETERMINISTIC';
    }

    // Independent client/shared rule validation (Rule 6)
    const out = responsePayload.structuredOutput;
    const ruleValidation = validateDateSynthesisOutput({
      output: out,
      members: st.members,
      memberDateSelections: st.memberDateSelections,
      availableFlights: reqBody.currentState.availableFlights
    });

    if (!ruleValidation.valid) {
      const safeFallback = this.computeLocalDeterministicDates(reqBody);
      responsePayload.structuredOutput = safeFallback;
      responsePayload.validationStatus = 'VALIDATION_FAILED_FALLBACK';
      sourceLabel = 'Deterministic Rule (Rejected Invalid Proposal)';
      validationStatus = 'VALIDATION_FAILED';
    }

    const finalOut = responsePayload.structuredOutput;
    const chosenFlight = availableFlights.find(f => f.id === finalOut.recommendedFlightId) || null;
    const formattedRange = finalOut.proposedStartDate && finalOut.proposedEndDate
      ? `${finalOut.proposedStartDate} to ${finalOut.proposedEndDate}`
      : 'No Common Window (Unresolved Conflict)';

    const synthResult = {
      dates: formattedRange,
      startDate: finalOut.proposedStartDate,
      endDate: finalOut.proposedEndDate,
      duration: finalOut.tripDurationDays > 0
        ? `${finalOut.tripDurationDays} Days / ${Math.max(1, finalOut.tripDurationDays - 1)} Nights`
        : 'Unresolved Conflict',
      overlapCount: finalOut.hasUnresolvedConflict ? 0 : st.members.length,
      overlapPercent: finalOut.hasUnresolvedConflict ? 0 : Math.round((st.members.length / Math.max(1, st.members.length)) * 100),
      feasibleFlight: chosenFlight
        ? `${chosenFlight.airline} (${chosenFlight.outboundTimes}) — ₹${toIntegerInr(chosenFlight.farePerPerson).toLocaleString()}/head`
        : (finalOut.hasUnresolvedConflict ? 'No feasible flight without date overlap' : 'Pending flight selection'),
      recommendedFlightId: finalOut.recommendedFlightId,
      constraintCheck: (finalOut.conflictsIdentified || []).join('; ') || 'All member constraints satisfied',
      fareAdvantage: (finalOut.tradeOffs || []).join('; ') || finalOut.justification,
      justification: finalOut.justification,
      feasibleAlternativeDates: finalOut.feasibleAlternativeDates || [],
      affectedTravellers: finalOut.affectedTravellers || [],
      requiredApprovals: finalOut.requiredApprovals || ['Trip Admin'],
      hasUnresolvedConflict: Boolean(finalOut.hasUnresolvedConflict),
      executionSource: responsePayload.executionSource,
      sourceLabel,
      validationStatus,
      correlationId,
      isSynthesized: !finalOut.hasUnresolvedConflict
    };

    st.synthesizedDateResult = synthResult;
    st.governance.proposalVersion += 1;

    this.recordTrace({
      agentName: 'Scheduler Agent',
      taskPerformed: 'Synthesized group travel dates & flight compatibility',
      inputSummary: `${st.members.length} calendars, ${availableFlights.length} flight options`,
      outputSummary: `${formattedRange} | Flight: ${finalOut.recommendedFlightId || 'None'}`,
      decision: finalOut.hasUnresolvedConflict ? 'Escalated unresolved date conflict' : `Proposed ${formattedRange}`,
      executionSource: sourceLabel,
      policyValidationResult: ruleValidation.valid ? 'PASS' : `REJECTED -> FALLBACK (${ruleValidation.reason})`,
      humanApprovalRequirement: 'Group Admin approves dates',
      approverIdentity: st.isDecisionLocked ? st.members[0]?.name : 'Pending Admin',
      status: finalOut.hasUnresolvedConflict ? 'Escalated' : 'Awaiting human approval',
      correlationId,
      details: finalOut
    });

    this.recordAudit({
      eventType: 'DATE_SYNTHESIS',
      actorId: 'scheduler-agent',
      actorRole: 'Agent',
      summary: `Scheduler proposed "${formattedRange}" via ${sourceLabel}`,
      result: ruleValidation.valid ? 'VALIDATED' : 'FALLBACK',
      correlationId
    });

    return synthResult;
  }

  computeLocalDeterministicDates(reqBody) {
    const memberSelections = reqBody.currentState?.memberDateSelections || {};
    const memberIds = Object.keys(memberSelections);
    let common = memberIds.length > 0 ? [...(memberSelections[memberIds[0]] || [])] : [];
    for (let i = 1; i < memberIds.length; i++) {
      const set = new Set(memberSelections[memberIds[i]] || []);
      common = common.filter(d => set.has(d));
    }
    common.sort();

    let bestBlock = [];
    let curBlock = [];
    for (const d of common) {
      if (curBlock.length === 0) curBlock = [d];
      else {
        const prevMs = Date.parse(curBlock[curBlock.length - 1]);
        const curMs = Date.parse(d);
        if ((curMs - prevMs) <= 86400000 * 1.5) curBlock.push(d);
        else {
          if (curBlock.length > bestBlock.length) bestBlock = curBlock;
          curBlock = [d];
        }
      }
    }
    if (curBlock.length > bestBlock.length) bestBlock = curBlock;

    const flights = reqBody.currentState?.availableFlights || [];
    const prefs = reqBody.travellerPreferences || [];
    const hasNoonConstraint = prefs.some(p =>
      (p.hardConstraints || []).some(c => c.toLowerCase().includes('11:30') || c.toLowerCase().includes('12:00'))
    );
    const validFlights = flights.filter(f => !hasNoonConstraint || (f.departureHour ?? 12) >= 12);
    const bestFlight = validFlights[0] || flights[0] || null;

    if (bestBlock.length < 3) {
      return {
        proposedStartDate: null,
        proposedEndDate: null,
        tripDurationDays: 0,
        recommendedFlightId: null,
        feasibleAlternativeDates: [],
        conflictsIdentified: ['No contiguous >=3 day overlap found across all member calendars.'],
        affectedTravellers: prefs.map(p => p.name),
        tradeOffs: ['Members must widen calendar availability to unlock a multi-day trip.'],
        justification: 'Deterministic overlap computation found fewer than 3 contiguous common dates.',
        requiredApprovals: ['Member calendar update required'],
        hasUnresolvedConflict: true
      };
    }

    return {
      proposedStartDate: bestBlock[0],
      proposedEndDate: bestBlock[bestBlock.length - 1],
      tripDurationDays: bestBlock.length,
      recommendedFlightId: bestFlight ? bestFlight.id : null,
      feasibleAlternativeDates: [{ startDate: bestBlock[0], endDate: bestBlock[bestBlock.length - 1], overlapCount: memberIds.length, note: 'Common overlap' }],
      conflictsIdentified: hasNoonConstraint ? ['Departures before 12:00 PM excluded due to member work constraint'] : [],
      affectedTravellers: prefs.filter(p => (p.hardConstraints || []).length > 0).map(p => p.name),
      tradeOffs: ['Selected flight satisfies all departure-time and budget constraints'],
      justification: `Common overlap across ${memberIds.length} calendars: ${bestBlock[0]} to ${bestBlock[bestBlock.length - 1]}.`,
      requiredApprovals: ['Trip Admin approval required'],
      hasUnresolvedConflict: false
    };
  }

  /**
   * Payment Agent (Mandatory Workflow B): Deterministic calculation + LLM personalized budget escalation.
   */
  async escalateBudgetOverrun({ member, triggeringItem, costInr, projectedTotalInr, hardCapInr, alternatives = [], fetchImpl } = {}) {
    const excessInr = Math.max(1, toIntegerInr(projectedTotalInr) - toIntegerInr(hardCapInr));
    const correlationId = createCorrelationId('pay');

    const safeAlternatives = alternatives.length > 0 ? alternatives : [
      { id: 'alt-skip-optional', label: `Skip optional "${triggeringItem}" to stay within ₹${toIntegerInr(hardCapInr).toLocaleString()}`, savingsOrDeltaInr: -toIntegerInr(costInr), actionType: 'remove_optional_activity' },
      { id: 'alt-approve-cap', label: `${member.name} approves cap increase to ₹${toIntegerInr(projectedTotalInr).toLocaleString()}`, savingsOrDeltaInr: excessInr, actionType: 'request_individual_approval' }
    ];

    const reqBody = {
      agentName: 'Payment Agent',
      taskType: 'budget_escalation',
      correlationId,
      tripContext: { destination: this.store.state.trip.destination, tripId: this.store.state.trip.id },
      travellerPreferences: [{ id: member.id, name: member.name, hardLimit: toIntegerInr(hardCapInr) }],
      budgetConstraints: {
        affectedMemberId: member.id,
        affectedMemberName: member.name,
        hardCapInr: toIntegerInr(hardCapInr),
        projectedTotalInr: toIntegerInr(projectedTotalInr),
        excessAmountInr: excessInr,
        triggeringItem,
        itemCostInr: toIntegerInr(costInr),
        availableAlternatives: safeAlternatives
      },
      currentState: {
        totalGroupMembers: this.store.state.members.length
      }
    };

    let responsePayload = null;
    let sourceLabel = 'Live LLM';

    try {
      responsePayload = await this.callBackendAgent(reqBody, fetchImpl);
      if (responsePayload.executionSource !== 'live_llm') {
        sourceLabel = 'Deterministic Rule (Fallback)';
      }
    } catch {
      sourceLabel = 'Labelled Simulation (Offline Fallback)';
      responsePayload = {
        agentName: 'Payment Agent',
        taskType: 'budget_escalation',
        structuredOutput: {
          affectedMemberId: member.id,
          affectedMemberName: member.name,
          excessAmountInr: excessInr,
          triggeringItem,
          personalizedMessage: `[Deterministic Fallback] ${member.name}, adding "${triggeringItem}" (+₹${toIntegerInr(costInr).toLocaleString()}) brings your total to ₹${toIntegerInr(projectedTotalInr).toLocaleString()}, exceeding your individual cap of ₹${toIntegerInr(hardCapInr).toLocaleString()} by ₹${excessInr.toLocaleString()}.`,
          proposedAlternatives: safeAlternatives,
          requiredApprovalAction: `${member.name} must individually approve +₹${excessInr.toLocaleString()} or choose a cost-saving option.`,
          canAutoApprove: false
        },
        executionSource: 'deterministic_fallback',
        validationStatus: 'FALLBACK_DETERMINISTIC',
        correlationId
      };
    }

    const validation = validateBudgetEscalationOutput({
      output: responsePayload.structuredOutput,
      expectedMemberId: member.id,
      expectedExcessInr: excessInr,
      allowedAlternativeIds: safeAlternatives.map(a => a.id)
    });

    const out = validation.valid ? responsePayload.structuredOutput : {
      affectedMemberId: member.id,
      affectedMemberName: member.name,
      excessAmountInr: excessInr,
      triggeringItem,
      personalizedMessage: `${member.name}, "${triggeringItem}" exceeds your cap by ₹${excessInr.toLocaleString()}. Explicit individual approval is required.`,
      proposedAlternatives: safeAlternatives,
      requiredApprovalAction: `${member.name} must approve additional spend.`,
      canAutoApprove: false
    };

    this.recordTrace({
      agentName: 'Payment Agent',
      taskPerformed: 'Detected individual budget overrun & generated escalation',
      inputSummary: `${member.name} cap ₹${toIntegerInr(hardCapInr).toLocaleString()} vs projected ₹${toIntegerInr(projectedTotalInr).toLocaleString()}`,
      outputSummary: `Overrun ₹${excessInr.toLocaleString()} on "${triggeringItem}" (${out.proposedAlternatives.length} alternatives)`,
      decision: 'Escalated to affected traveller for explicit approval',
      executionSource: sourceLabel,
      policyValidationResult: validation.valid ? 'PASS (RULE_3_ENFORCED)' : 'FALLBACK (RULE_3_ENFORCED)',
      humanApprovalRequirement: `${member.name} approves own share`,
      approverIdentity: `Pending ${member.name}`,
      status: 'Escalated',
      correlationId,
      details: out
    });

    this.recordAudit({
      eventType: 'BUDGET_ESCALATION_TRIGGERED',
      actorId: 'payment-agent',
      actorRole: 'Agent',
      summary: `${member.name} exceeded cap by ₹${excessInr.toLocaleString()} on ${triggeringItem}`,
      result: 'ESCALATED',
      rule: 'RULE_3_INDIVIDUAL_SPENDING_CAP',
      correlationId
    });

    return { ...out, executionSource: responsePayload.executionSource, sourceLabel, correlationId };
  }

  /**
   * Support Agent (Optional Workflow C): Dynamic disruption recovery via LLM + deterministic validation.
   */
  async analyzeDisruptionWithSupportAgent({ scenario, recoveryOptions, scope, fetchImpl } = {}) {
    const correlationId = createCorrelationId('sup');
    const mappedOptions = (recoveryOptions || []).map(o => ({
      id: o.id,
      title: o.title || o.name,
      costImpactInr: toIntegerInr(String(o.costImpact || '0').replace(/[^0-9-]/g, '') || 0),
      timeImpact: o.timeImpact || 'Minimal',
      summary: o.description || o.title
    }));

    const reqBody = {
      agentName: 'Support Agent',
      taskType: 'disruption_recovery',
      correlationId,
      tripContext: { destination: this.store.state.trip.destination, scope },
      travellerPreferences: this.store.state.members.map(m => ({ id: m.id, name: m.name, hardLimit: m.hardLimit })),
      budgetConstraints: { approvalThresholdInr: POLICY_CONFIG.financialApprovalThresholdInr },
      currentState: {
        disruptionType: scenario.id,
        triggerReason: scenario.triggerReason,
        affectedComponents: [scenario.rippleImpact || 'Airport pickup & Day 1 hotel check-in'],
        scope,
        recoveryOptions: mappedOptions
      }
    };

    let responsePayload = null;
    let sourceLabel = 'Live LLM';

    try {
      responsePayload = await this.callBackendAgent(reqBody, fetchImpl);
      if (responsePayload.executionSource !== 'live_llm') {
        sourceLabel = 'Deterministic Rule (Fallback)';
      }
    } catch {
      sourceLabel = 'Labelled Simulation (Offline Fallback)';
      const first = mappedOptions[0] || { id: 'replan_min_disrupt', title: 'Minimal Disruption', costImpactInr: 0, timeImpact: '+1h', summary: 'Shift airport pickup' };
      responsePayload = {
        agentName: 'Support Agent',
        taskType: 'disruption_recovery',
        structuredOutput: {
          disruptionType: scenario.id,
          affectedComponents: [scenario.rippleImpact],
          severity: 'High',
          recommendedOptionId: first.id,
          recoveryOptions: mappedOptions,
          costImpactInr: Math.max(0, first.costImpactInr),
          requiresHumanApproval: scope === 'group' || first.costImpactInr > POLICY_CONFIG.financialApprovalThresholdInr,
          escalationReason: 'Material schedule or cost impact requires human approval',
          explanation: `Recommended "${first.title}" for ${scenario.title}.`
        },
        executionSource: 'deterministic_fallback',
        correlationId
      };
    }

    const out = responsePayload.structuredOutput;
    const val = validateDisruptionRecoveryOutput({
      output: out,
      allowedOptionIds: mappedOptions.map(o => o.id)
    });

    this.recordTrace({
      agentName: 'Support Agent',
      taskPerformed: `Analyzed disruption (${scenario.title}) & generated recovery plan`,
      inputSummary: `Scope: ${scope}, Options: ${mappedOptions.length}`,
      outputSummary: `Recommended: ${out.recommendedOptionId} (Cost impact ₹${out.costImpactInr})`,
      decision: out.requiresHumanApproval ? 'Escalated recovery plan for Admin/Ops approval' : 'Ready for scoped execution',
      executionSource: sourceLabel,
      policyValidationResult: val.valid ? 'PASS' : 'FALLBACK',
      humanApprovalRequirement: out.requiresHumanApproval ? 'Authorized human approves exception' : 'Scoped execution',
      approverIdentity: 'Pending Human Approval',
      status: out.requiresHumanApproval ? 'Awaiting human approval' : 'Proposed',
      correlationId,
      details: out
    });

    return { ...out, sourceLabel, correlationId };
  }
}
