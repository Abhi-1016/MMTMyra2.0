// scratch/test-agentic-governance-suite.mjs
// Comprehensive Verification Suite for Tests 1-15 (Mocked LLM Fixtures + Deterministic Governance Rules)

import { tripState } from '../js/trip-state.js';
import { handleAgentRequest } from '../backend/agent-handler.js';
import { governanceStore } from '../backend/governance-store.js';
import { createAppServer } from '../scratch/server.js';
import { computeDynamicDestinationScores } from '../js/agents/scoring.js';
import { POLICY_CONFIG } from '../js/governance/policy-config.js';

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    console.log(`✅ PASS: ${msg}`);
    passed++;
  } else {
    console.error(`❌ FAIL: ${msg}`);
    failed++;
  }
}

console.log('=== RUNNING 15-SCENARIO AGENTIC GOVERNANCE TEST SUITE (MOCKED LLM FIXTURES) ===\n');

// Test 1: Dynamic date synthesis (different availability -> different feasible dates; no overlap -> unresolved conflict)
{
  const StoreClass = tripState.constructor;
  const s1 = new StoreClass();
  s1.state.memberDateSelections = {
    'user-1': ['2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19'],
    'user-2': ['2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19'],
    'user-3': ['2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19'],
    'user-4': ['2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19']
  };
  const r1 = s1.synthesizeOptimalGroupDates();

  s1.state.memberDateSelections = {
    'user-1': ['2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25'],
    'user-2': ['2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25'],
    'user-3': ['2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25'],
    'user-4': ['2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25']
  };
  const r2 = s1.synthesizeOptimalGroupDates();

  assert(r1.dates !== r2.dates && r2.dates.includes('22 Oct') && r2.dates.includes('25 Oct'), 'Test 1a: Changing traveller availability dynamically changes synthesized dates');

  // Disjoint calendars -> unresolved conflict (no canned fallback)
  s1.state.memberDateSelections['user-3'] = ['2026-10-01', '2026-10-02'];
  const rConflict = s1.synthesizeOptimalGroupDates();
  assert(rConflict.hasUnresolvedConflict === true, 'Test 1b: Disjoint availability surfaces explicit unresolved conflict');
}

// Test 2: Hard constraint overrides majority vote
{
  const StoreClass = tripState.constructor;
  const s2 = new StoreClass();
  s2.state.members.forEach(m => s2.depositMemberWalletContribution(m.id, null, m.id));
  // Majority (3/4) votes for SpiceJet 06:15 AM flight, which violates Rohan's 11:30 AM hard constraint
  s2.castFlightVote('user-1', 'fl-del-spicejet-alt2');
  s2.castFlightVote('user-2', 'fl-del-spicejet-alt2');
  s2.castFlightVote('user-4', 'fl-del-spicejet-alt2');
  s2.castFlightVote('user-3', 'fl-del-indigo-best');
  assert(s2.state.selectedFlightId === 'fl-del-spicejet-alt2', 'Test 2a: Majority voted for early 06:15 AM flight');
  const blocked = s2.executeAgenticFlightBooking();
  assert(blocked.success === false && blocked.rule === 'RULE_1_HARD_CONSTRAINTS_OVERRIDE_MAJORITY', 'Test 2b: Rule 1 blocked majority-preferred option violating Rohan hard constraint');
}

// Test 3: Individual budget violation (group budget satisfied, 1 traveller cap exceeded)
{
  const StoreClass = tripState.constructor;
  const s3 = new StoreClass();
  s3.setPersona('user-3'); // Rohan hardLimit = 29,000
  // Existing default selections + 20,500 base; adding 8,000 activity pushes Rohan (> 29,000) while group avg stays compliant
  s3.state.candidateActivities[2].push({ id: 'act-lux-heli', title: 'Helicopter Canyon Charter', cost: 8000, duration: '1 hr', category: 'Luxury', tags: ['Luxury'] });
  const res = s3.toggleActivityChoice(2, 'act-lux-heli');
  assert(res && res.blocked === true && s3.state.budgetAlert !== null, 'Test 3a: Individual cap violation triggered Payment Agent escalation');
  assert(s3.state.budgetAlert.memberId === 'user-3' && s3.state.budgetAlert.excessAmount > 0, 'Test 3b: Escalation identifies affected member and exact integer INR excess');
}

// Test 4: Human payment approval (Admin cannot approve another member's share)
{
  const StoreClass = tripState.constructor;
  const s4 = new StoreClass();
  const bypassAttempt = s4.depositMemberWalletContribution('user-2', 22000, 'user-1'); // Kabir tries to approve Priya
  assert(bypassAttempt.success === false && bypassAttempt.error.includes('Decision rights violation'), 'Test 4a: Admin cannot approve another traveller individual payment share');
  const poolAttempt = s4.approveAllWalletDeposits();
  assert(poolAttempt.success === false, 'Test 4b: Pool approval blocked while members have not individually consented');
  s4.state.members.forEach(m => s4.depositMemberWalletContribution(m.id, null, m.id));
  const poolOk = s4.approveAllWalletDeposits();
  assert(poolOk.success === true, 'Test 4c: Pool approval succeeds once each member approves their own share');
}

// Test 5: Booking dependencies (hotel blocked before flight booked)
{
  const StoreClass = tripState.constructor;
  const s5 = new StoreClass();
  s5.state.members.forEach(m => s5.depositMemberWalletContribution(m.id, null, m.id));
  const blockedHotel = s5.executeAgenticHotelLocationBooking(0);
  assert(blockedHotel.success === false && blockedHotel.rule === 'RULE_5_BOOKING_DEPENDENCY', 'Test 5: Hotel booking strictly blocked until flight is booked');
}

// Test 6: 72-hour plan lock
{
  const StoreClass = tripState.constructor;
  const s6 = new StoreClass();
  const expiredTs = Date.now() - (73 * 60 * 60 * 1000);
  s6.setPlanStartTimestamp(expiredTs);
  const lockInfo = s6.getPlanLockStatus();
  assert(lockInfo.locked === true && lockInfo.lockStatus === 'LOCKED_WITH_UNRESOLVED_APPROVALS', 'Test 6a: Expired 72h window locks plan with unresolved approvals');
  const modAttempt = s6.swapMacroDays(0, 1);
  // Check guard via approveFinalTravelDates or toggleActivityChoice
  const actAttempt = s6.toggleActivityChoice(2, 'act-203');
  assert(actAttempt && actAttempt.success === false && actAttempt.error.includes('72-hour'), 'Test 6b: Modifications blocked after 72h deadline expiry');
}

// Test 7: Financial approval threshold (refund above ₹5,000 requires Operations approval)
{
  const StoreClass = tripState.constructor;
  const s7 = new StoreClass();
  s7.simulateCancellation('user-2'); // refund ~16,200 > 5,000 threshold
  const escalated = s7.executeCancellation('user-2');
  assert(escalated.success === false && escalated.escalated === true && escalated.rule === 'RULE_4_FINANCIAL_APPROVAL_THRESHOLD', 'Test 7a: Above-threshold refund escalated for Operations approval');
  s7.approveRefundAboveThreshold('Ops Officer', 'Operations');
  const executed = s7.executeCancellation('user-2');
  assert(executed.success === true, 'Test 7b: Refund executes after Operations approval');
}

// Test 8: Emergency kill switch (blocks autonomous booking & payment & edits)
{
  const StoreClass = tripState.constructor;
  const s8 = new StoreClass();
  s8.setPersona('user-1'); // Trip Admin
  const ks = s8.toggleKillSwitch(true, 'Safety audit pause');
  assert(ks.success === true && s8.state.governance.killSwitchActive === true, 'Test 8a: Admin activated kill switch');
  const blockedFlight = s8.executeAgenticFlightBooking();
  assert(blockedFlight.success === false && blockedFlight.error.includes('PAUSED'), 'Test 8b: Autonomous flight booking blocked when kill switch active');
  const nonAdminResume = (() => { s8.setPersona('user-2'); return s8.toggleKillSwitch(false); })();
  assert(nonAdminResume.success === false, 'Test 8c: Non-admin member cannot deactivate kill switch');
  s8.setPersona('user-1');
  s8.toggleKillSwitch(false);
  assert(s8.state.governance.killSwitchActive === false, 'Test 8d: Admin resumed autonomous execution');
}

// Test 9: Invalid / contradictory LLM output rejected by Ajv + policy engine -> labelled fallback
{
  const mockMalformedCaller = async () => ({
    provider: 'mock',
    model: 'mock-fixture',
    rawText: '{"bad": true}',
    parsedJson: {
      proposedStartDate: '2026-10-16',
      proposedEndDate: '2026-10-19',
      tripDurationDays: 4,
      recommendedFlightId: 'HALLUCINATED-FLIGHT-999', // Hallucinated ID!
      feasibleAlternativeDates: [],
      conflictsIdentified: [],
      affectedTravellers: [],
      tradeOffs: [],
      justification: 'Mocked invalid hallucinated flight test.',
      requiredApprovals: ['Trip Admin'],
      hasUnresolvedConflict: false
    },
    usage: null
  });

  const resp = await handleAgentRequest({
    agentName: 'Scheduler Agent',
    taskType: 'date_synthesis',
    correlationId: 'test-9-invalid-llm',
    tripContext: { destination: 'Meghalaya' },
    travellerPreferences: [{ id: 'user-1', name: 'Kabir Roy', hardLimit: 38000, hardConstraints: [] }],
    budgetConstraints: { maxPerPersonInr: 38000 },
    currentState: {
      memberDateSelections: { 'user-1': ['2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19'] },
      availableFlights: [{ id: 'fl-del-indigo-best', departureHour: 12, farePerPerson: 8900 }]
    }
  }, { llmCaller: mockMalformedCaller });

  assert(resp.payload.executionSource === 'deterministic_fallback' && resp.payload.validationStatus === 'FALLBACK_DETERMINISTIC', 'Test 9: Hallucinated/contradictory LLM output rejected and replaced with labelled deterministic fallback');
}

// Test 10: API failure (timeout / rate limit) -> graceful fallback
{
  const mockTimeoutCaller = async () => {
    const err = new Error('Simulated 429 rate limit / timeout');
    err.isRateLimit = true;
    throw err;
  };
  const resp = await handleAgentRequest({
    agentName: 'Payment Agent',
    taskType: 'budget_escalation',
    correlationId: 'test-10-api-fail',
    tripContext: { destination: 'Meghalaya' },
    travellerPreferences: [{ id: 'user-3', name: 'Rohan Varma', hardLimit: 29000 }],
    budgetConstraints: { affectedMemberId: 'user-3', affectedMemberName: 'Rohan Varma', excessAmountInr: 1400, triggeringItem: 'Zipline' },
    currentState: {}
  }, { llmCaller: mockTimeoutCaller });

  assert(resp.statusCode === 200 && resp.payload.executionSource === 'deterministic_fallback' && resp.payload.structuredOutput.canAutoApprove === false, 'Test 10: API timeout/rate-limit handled gracefully with labelled fallback and canAutoApprove=false');
}

// Test 11: Agent Trace generated from real workflow events
{
  const StoreClass = tripState.constructor;
  const s11 = new StoreClass();
  const initialCount = s11.state.agentTrace.length;
  s11.synthesizeOptimalGroupDates();
  s11.state.members.forEach(m => s11.depositMemberWalletContribution(m.id, null, m.id));
  s11.executeAgenticFlightBooking();
  const afterCount = s11.state.agentTrace.length;
  const hasBookingTrace = s11.state.agentTrace.some(t => t.agentName === 'Booking Agent' && t.status === 'Executed');
  assert(afterCount > initialCount && hasBookingTrace, 'Test 11: Agent Trace panel records real workflow events with agent, validation & status');
}

// Test 12: Approval invalidation when itinerary or amount changes
{
  const StoreClass = tripState.constructor;
  const s12 = new StoreClass();
  s12.state.members.forEach(m => s12.depositMemberWalletContribution(m.id, null, m.id));
  const vBefore = s12.state.governance.proposalVersion;
  s12.selectTransitMode('train'); // Material change -> bumps proposalVersion & invalidates prior approvals
  const vAfter = s12.state.governance.proposalVersion;
  const blocked = s12.executeAgenticFlightBooking();
  assert(vAfter > vBefore && blocked.success === false, 'Test 12: Material change invalidates prior approvals and blocks execution until re-approved');
}

// Test 13: Server-side authorization bypass rejection (HTTP API)
{
  governanceStore.reset();
  const server = createAppServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 13a: Admin tries to approve Priya's individual payment share via raw API call -> 403
    const r1 = await fetch(`${baseUrl}/api/governance/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'individual_payment', targetMemberId: 'user-2', actorId: 'user-1', actorRole: 'Trip Admin' })
    });
    assert(r1.status === 403, 'Test 13a: Server rejects Admin approving another member payment share (HTTP 403)');

    // 13b: Direct API attempt to execute hotel booking before flight booking -> 409 Rule 5
    const r2 = await fetch(`${baseUrl}/api/governance/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actionType: 'booking', targetStage: 'hotel', actorId: 'user-1', actorRole: 'Trip Admin' })
    });
    assert(r2.status === 409, 'Test 13b: Server blocks direct API hotel execution before flight booking (HTTP 409)');

    // 13c: Non-admin tries to disable kill switch -> 403
    const r3 = await fetch(`${baseUrl}/api/governance/kill-switch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: true, actorId: 'user-2', actorRole: 'Member' })
    });
    assert(r3.status === 403, 'Test 13c: Server blocks non-admin kill-switch toggle (HTTP 403)');
  } finally {
    server.close();
  }
}

// Test 14: Dynamic consensus scoring responds to member preference & budget changes
{
  const StoreClass = tripState.constructor;
  const s14 = new StoreClass();
  const scores1 = s14.getDynamicDestinationScores();
  const kashmir1 = scores1.find(d => d.id === 'kashmir');
  // Lower Rohan's hard limit to 24000 -> Meghalaya (25500) & Kashmir (34500) become infeasible, Goa (23500) becomes top feasible!
  s14.state.members.find(m => m.id === 'user-3').hardLimit = 24000;
  const scores2 = s14.getDynamicDestinationScores();
  assert(scores2[0].id === 'goa' && scores2[0].feasible === true && !scores2.find(d => d.id === 'meghalaya').feasible, 'Test 14: Dynamic consensus scoring re-ranks and gates options when member budget constraint tightens');
  assert(kashmir1.currentScore !== undefined, 'Test 14b: Scoring engine computes dynamic numeric scores');
}

// Test 15: 5-Friend End-to-End Demo initialization + monitoring metrics calculation
{
  const StoreClass = tripState.constructor;
  const s15 = new StoreClass();
  const demo = s15.initializeFiveFriendDemo();
  const metrics = s15.getMonitoringMetrics();
  assert(demo.memberCount === 5 && s15.state.members.length === 5, 'Test 15a: 5-friend demonstration scenario initializes cleanly');
  assert(metrics.auditErrorRate.denominator > 0 && metrics.paymentFailureRate.display === 'N/A', 'Test 15b: Monitoring metrics compute dynamic ratios and show N/A when denominator is zero');
}

console.log(`\n================================================`);
console.log(`AGENTIC GOVERNANCE SUITE: ${passed} PASSED, ${failed} FAILED`);
console.log(`================================================\n`);
if (failed > 0) process.exit(1);
