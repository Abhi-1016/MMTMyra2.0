// backend/governance-store.js - Server-Side Authoritative Governance & Execution Gate
import fs from 'fs';
import path from 'path';
import {
  validateKillSwitch,
  validateRule2PlanLock,
  validateRule4FinancialThreshold,
  validateRule5BookingDependency,
  validateProposalApproval,
  evaluatePlanLockStatus,
  toIntegerInr
} from '../js/governance/policy-engine.js';
import { POLICY_CONFIG } from '../js/governance/policy-config.js';
import { appendAuditLog, logsDir } from './logger.js';

const STATE_FILE = path.join(logsDir, 'governance-state.json');

function createInitialGovernanceState() {
  return {
    killSwitchActive: false,
    killSwitchUpdatedBy: null,
    killSwitchUpdatedAt: null,
    killSwitchReason: null,
    planStartTimestamp: Date.now(),
    isManualPlanLocked: false,
    proposalVersion: 1,
    isFlightBooked: false,
    isHotelBooked: false,
    isCabBooked: false,
    isActivitiesPrebooked: false,
    approvals: {
      dates: null,
      itinerary: null,
      payments: {}, // memberId -> approvalRecord
      disruption: null,
      refund: null
    },
    metrics: {
      totalAuditEvents: 0,
      auditErrors: 0,
      approvalsRequested: 0,
      approvalsGranted: 0,
      invitationsSent: 4,
      invitationsAccepted: 4,
      paymentAttempts: 0,
      paymentFailures: 0
    }
  };
}

class GovernanceStore {
  constructor() {
    this.state = createInitialGovernanceState();
    this.loadFromDisk();
  }

  loadFromDisk() {
    try {
      if (fs.existsSync(STATE_FILE)) {
        const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
        this.state = { ...createInitialGovernanceState(), ...raw };
      }
    } catch {
      this.state = createInitialGovernanceState();
    }
  }

  saveToDisk() {
    try {
      if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });
      fs.writeFileSync(STATE_FILE, JSON.stringify(this.state, null, 2), 'utf8');
    } catch {
      // Non-fatal in read-only test contexts
    }
  }

  getPublicState() {
    const lockInfo = evaluatePlanLockStatus({
      planStartTimestamp: this.state.planStartTimestamp,
      isManualLocked: this.state.isManualPlanLocked,
      pendingApprovals: this.getPendingApprovalsList()
    });
    return {
      ...this.state,
      planLock: lockInfo,
      monitoring: this.computeMonitoringMetrics()
    };
  }

  getPendingApprovalsList() {
    const pending = [];
    if (!this.state.approvals.dates) pending.push('Travel Dates (Admin)');
    if (!this.state.approvals.itinerary) pending.push('Macro Itinerary (Admin)');
    return pending;
  }

  setKillSwitch({ active, actorId, actorRole, reason }) {
    if (!['Trip Admin', 'Admin', 'Operations'].includes(actorRole)) {
      appendAuditLog({
        eventType: 'AUTHORIZATION_DENIED',
        actorId,
        actorRole,
        action: active ? 'ACTIVATE_KILL_SWITCH' : 'RESUME_KILL_SWITCH',
        result: 'REJECTED',
        reason: 'Only Trip Admin or Operations may toggle the emergency kill switch.'
      });
      return { ok: false, statusCode: 403, error: 'Unauthorized: Only Trip Admin or Operations may toggle the kill switch.' };
    }

    this.state.killSwitchActive = Boolean(active);
    this.state.killSwitchUpdatedBy = actorId;
    this.state.killSwitchUpdatedAt = new Date().toISOString();
    this.state.killSwitchReason = reason || (active ? 'Administrator paused autonomous execution' : 'Administrator resumed autonomous execution');
    this.state.metrics.totalAuditEvents += 1;
    this.saveToDisk();

    const audit = appendAuditLog({
      eventType: active ? 'KILL_SWITCH_ACTIVATED' : 'KILL_SWITCH_DEACTIVATED',
      actorId,
      actorRole,
      result: 'SUCCESS',
      reason: this.state.killSwitchReason
    });

    return { ok: true, state: this.getPublicState(), audit };
  }

  recordApproval({ scope, targetMemberId = null, actorId, actorName, actorRole, decision = 'Approved', proposalVersion, approvedAmountInr = null }) {
    if (!actorId || !actorRole) {
      return { ok: false, statusCode: 400, error: 'actorId and actorRole are required.' };
    }
    if (actorRole === 'Agent' || actorRole === 'AI') {
      return { ok: false, statusCode: 403, error: 'Agents cannot impersonate human approvers.' };
    }
    if (scope === 'individual_payment' && targetMemberId && actorId !== targetMemberId) {
      this.state.metrics.auditErrors += 1;
      appendAuditLog({
        eventType: 'APPROVAL_REJECTED',
        actorId,
        actorRole,
        targetMemberId,
        result: 'REJECTED',
        reason: `Admin/Member ${actorId} attempted to approve ${targetMemberId}'s individual payment share.`
      });
      this.saveToDisk();
      return {
        ok: false,
        statusCode: 403,
        error: `Decision rights violation: ${actorName || actorId} cannot approve ${targetMemberId}'s individual payment share.`
      };
    }

    const record = {
      scope,
      targetMemberId,
      actorId,
      actorName: actorName || actorId,
      role: actorRole,
      decision,
      proposalVersion: proposalVersion ?? this.state.proposalVersion,
      approvedAmountInr: approvedAmountInr !== null ? toIntegerInr(approvedAmountInr) : undefined,
      timestamp: new Date().toISOString()
    };

    if (scope === 'individual_payment' && targetMemberId) {
      this.state.approvals.payments[targetMemberId] = record;
    } else if (scope === 'dates') {
      this.state.approvals.dates = record;
    } else if (scope === 'itinerary') {
      this.state.approvals.itinerary = record;
    } else if (scope === 'disruption') {
      this.state.approvals.disruption = record;
    } else if (scope === 'refund') {
      this.state.approvals.refund = record;
    }

    this.state.metrics.approvalsRequested += 1;
    if (decision === 'Approved') this.state.metrics.approvalsGranted += 1;
    this.state.metrics.totalAuditEvents += 1;
    this.saveToDisk();

    const audit = appendAuditLog({
      eventType: `HUMAN_${decision.toUpperCase()}`,
      scope,
      actorId,
      actorRole,
      targetMemberId,
      proposalVersion: record.proposalVersion,
      approvedAmountInr: record.approvedAmountInr,
      result: 'RECORDED'
    });

    return { ok: true, approval: record, state: this.getPublicState(), audit };
  }

  bumpProposalVersion({ reason, actorId = 'system' }) {
    this.state.proposalVersion += 1;
    // Material changes invalidate prior payment approvals
    this.state.approvals.payments = {};
    this.state.metrics.totalAuditEvents += 1;
    this.saveToDisk();

    appendAuditLog({
      eventType: 'PROPOSAL_VERSION_BUMPED_APPROVALS_INVALIDATED',
      actorId,
      proposalVersion: this.state.proposalVersion,
      reason
    });
    return this.state.proposalVersion;
  }

  executeGuardedAction({ actionType, targetStage, actorId, actorRole, memberIds = [], amountByMemberInr = {}, refundAmountInr = 0, proposalVersion }) {
    this.state.metrics.totalAuditEvents += 1;

    // 1. Kill switch check
    const ksCheck = validateKillSwitch({ killSwitchActive: this.state.killSwitchActive, actionType });
    if (!ksCheck.valid) {
      this.state.metrics.auditErrors += 1;
      appendAuditLog({ eventType: 'EXECUTION_BLOCKED', rule: ksCheck.rule, actorId, actionType, targetStage, reason: ksCheck.reason });
      this.saveToDisk();
      return { ok: false, statusCode: 423, rule: ksCheck.rule, error: ksCheck.reason };
    }

    // 2. 72-Hour Plan Lock check
    const lockCheck = validateRule2PlanLock({
      planStartTimestamp: this.state.planStartTimestamp,
      isManualLocked: this.state.isManualPlanLocked,
      pendingApprovals: this.getPendingApprovalsList(),
      actionType: targetStage ? 'execute_booking' : 'modify_itinerary'
    });
    if (!lockCheck.valid) {
      this.state.metrics.auditErrors += 1;
      appendAuditLog({ eventType: 'EXECUTION_BLOCKED', rule: lockCheck.rule, actorId, actionType, targetStage, reason: lockCheck.reason });
      this.saveToDisk();
      return { ok: false, statusCode: 423, rule: lockCheck.rule, error: lockCheck.reason };
    }

    // 3. Booking dependency check (Rule 5)
    if (targetStage) {
      const depCheck = validateRule5BookingDependency({ targetStage, state: this.state });
      if (!depCheck.valid) {
        this.state.metrics.auditErrors += 1;
        appendAuditLog({ eventType: 'EXECUTION_BLOCKED', rule: depCheck.rule, actorId, targetStage, reason: depCheck.reason });
        this.saveToDisk();
        return { ok: false, statusCode: 409, rule: depCheck.rule, error: depCheck.reason };
      }
    }

    // 4. Proposal version & individual payment approvals check
    if (actionType === 'booking' && memberIds.length > 0) {
      this.state.metrics.paymentAttempts += 1;
      for (const mId of memberIds) {
        const approval = this.state.approvals.payments[mId];
        const check = validateProposalApproval({
          approvalRecord: approval,
          currentProposalVersion: proposalVersion ?? this.state.proposalVersion,
          requiredScope: 'individual_owner',
          targetMemberId: mId,
          expectedAmountInr: amountByMemberInr[mId] ?? null
        });
        if (!check.valid) {
          this.state.metrics.paymentFailures += 1;
          this.state.metrics.auditErrors += 1;
          appendAuditLog({ eventType: 'EXECUTION_BLOCKED', rule: 'HUMAN_APPROVAL_GATE', actorId, targetMemberId: mId, reason: check.reason });
          this.saveToDisk();
          return { ok: false, statusCode: 403, rule: 'HUMAN_APPROVAL_GATE', error: check.reason };
        }
      }
    }

    // 5. Financial threshold check for refunds/changes (Rule 4)
    if (actionType === 'refund_execution') {
      const thresholdCheck = validateRule4FinancialThreshold({
        amountInr: refundAmountInr,
        changeType: 'refund',
        approvalRecord: this.state.approvals.refund
      });
      if (!thresholdCheck.valid) {
        this.state.metrics.auditErrors += 1;
        appendAuditLog({ eventType: 'EXECUTION_BLOCKED', rule: thresholdCheck.rule, actorId, amountInr: refundAmountInr, reason: thresholdCheck.reason });
        this.saveToDisk();
        return { ok: false, statusCode: 403, rule: thresholdCheck.rule, error: thresholdCheck.reason };
      }
    }

    // State transition
    if (targetStage === 'flight') this.state.isFlightBooked = true;
    if (targetStage === 'hotel') this.state.isHotelBooked = true;
    if (targetStage === 'cab') this.state.isCabBooked = true;
    if (targetStage === 'activities') this.state.isActivitiesPrebooked = true;
    this.saveToDisk();

    const audit = appendAuditLog({
      eventType: 'BOOKING_EXECUTED',
      actorId,
      actorRole,
      actionType,
      targetStage,
      proposalVersion: this.state.proposalVersion,
      result: 'EXECUTED'
    });

    return { ok: true, state: this.getPublicState(), audit };
  }

  reset(customPatch = {}) {
    this.state = { ...createInitialGovernanceState(), ...customPatch };
    this.saveToDisk();
    appendAuditLog({ eventType: 'GOVERNANCE_STATE_RESET', actorId: 'system', result: 'RESET' });
    return this.getPublicState();
  }

  computeMonitoringMetrics() {
    const m = this.state.metrics;
    const t = POLICY_CONFIG.monitoringThresholds;

    const calc = (num, den, threshold, comparator) => {
      if (!den || den <= 0) {
        return { valuePct: null, display: 'N/A (Insufficient data)', numerator: num, denominator: den, status: 'Insufficient data', threshold };
      }
      const pct = Number(((num / den) * 100).toFixed(1));
      const breached = comparator === 'gt' ? pct > threshold : pct < threshold;
      const near = comparator === 'gt' ? pct > threshold * 0.8 : pct < threshold * 1.05;
      const status = breached ? 'Critical' : near ? 'Warning' : 'Normal';
      return { valuePct: pct, display: `${pct}%`, numerator: num, denominator: den, status, threshold };
    };

    return {
      auditErrorRate: calc(m.auditErrors, m.totalAuditEvents, t.auditErrorRateMaxPct, 'gt'),
      approvalRate: calc(m.approvalsGranted, m.approvalsRequested, t.approvalRateMinPct, 'lt'),
      invitationAcceptanceRate: calc(m.invitationsAccepted, m.invitationsSent, t.invitationAcceptanceRateMinPct, 'lt'),
      paymentFailureRate: calc(m.paymentFailures, m.paymentAttempts, t.paymentFailureRateMaxPct, 'gt')
    };
  }
}

export const governanceStore = new GovernanceStore();
