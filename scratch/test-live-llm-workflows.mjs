// scratch/test-live-llm-workflows.mjs
// Real Live LLM Inference Verification for Mandatory Workflows A & B + Optional Workflow C
// NOTE: This test makes actual API calls to the configured provider in .env (NOT mocked).

import { loadEnvFile, getLlmConfig } from '../backend/env.js';
import { handleAgentRequest } from '../backend/agent-handler.js';

loadEnvFile();
const cfg = getLlmConfig();

if (!cfg.configured) {
  console.log('⚠️ SKIPPED LIVE LLM TESTS: LLM_API_KEY is not configured in .env.');
  console.log('   Configure .env with a valid LLM_API_KEY and re-run to verify live inference.');
  process.exit(0);
}

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) {
    console.log(`✅ PASS [LIVE LLM]: ${msg}`);
    passed++;
  } else {
    console.error(`❌ FAIL [LIVE LLM]: ${msg}`);
    failed++;
  }
}

console.log(`=== RUNNING LIVE LLM WORKFLOW VERIFICATION (${cfg.provider} / ${cfg.model}) ===\n`);

// 1. Live Workflow A: Date Synthesis with Input Set 1 (16-20 Oct)
const resA1 = await handleAgentRequest({
  agentName: 'Scheduler Agent',
  taskType: 'date_synthesis',
  correlationId: `live-sched-1-${Date.now()}`,
  tripContext: { destination: 'Shillong & Cherrapunji, Meghalaya', desiredDurationDays: 4 },
  travellerPreferences: [
    { id: 'user-1', name: 'Kabir Roy', hardLimit: 38000, hardConstraints: [] },
    { id: 'user-3', name: 'Rohan Varma', hardLimit: 29000, hardConstraints: ['Office demo call until 11:30 AM on Day 1 (No flight before 12:00 PM)'] }
  ],
  budgetConstraints: { strictestIndividualCapInr: 29000 },
  currentState: {
    memberDateSelections: {
      'user-1': ['2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19', '2026-10-20'],
      'user-3': ['2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19', '2026-10-20']
    },
    availableFlights: [
      { id: 'fl-del-spicejet-alt2', flightNo: 'SG-491', airline: 'SpiceJet', outboundTimes: '06:15 AM - 08:45 AM', departureHour: 6, farePerPerson: 7200 },
      { id: 'fl-del-indigo-best', flightNo: '6E-2089', airline: 'IndiGo', outboundTimes: '12:15 PM - 02:40 PM', departureHour: 12, farePerPerson: 8900 }
    ]
  }
});

assert(resA1.payload.executionSource === 'live_llm', 'Workflow A1 used genuine live_llm execution');
assert(resA1.payload.validationStatus === 'VALIDATED', 'Workflow A1 passed Ajv + policy validation');
assert(resA1.payload.structuredOutput.recommendedFlightId === 'fl-del-indigo-best', 'Workflow A1 selected afternoon flight avoiding Rohan morning call');

// 2. Live Workflow A with Input Set 2 (22-25 Oct) -> must produce different dates!
const resA2 = await handleAgentRequest({
  agentName: 'Scheduler Agent',
  taskType: 'date_synthesis',
  correlationId: `live-sched-2-${Date.now()}`,
  tripContext: { destination: 'South Goa', desiredDurationDays: 4 },
  travellerPreferences: [
    { id: 'user-1', name: 'Kabir Roy', hardLimit: 38000, hardConstraints: [] },
    { id: 'user-2', name: 'Priya Menon', hardLimit: 30000, hardConstraints: ['Strict vegetarian'] }
  ],
  budgetConstraints: { strictestIndividualCapInr: 30000 },
  currentState: {
    memberDateSelections: {
      'user-1': ['2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25'],
      'user-2': ['2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25']
    },
    availableFlights: [
      { id: 'fl-goa-morning', flightNo: '6E-401', airline: 'IndiGo', outboundTimes: '09:00 AM - 11:30 AM', departureHour: 9, farePerPerson: 6400 }
    ]
  }
});

assert(resA2.payload.executionSource === 'live_llm', 'Workflow A2 used genuine live_llm execution');
assert(resA2.payload.structuredOutput.proposedStartDate !== resA1.payload.structuredOutput.proposedStartDate, 'Different traveller calendars produced different LLM-synthesized start dates');

// 3. Live Workflow B: Budget Escalation (Payment Agent)
const resB = await handleAgentRequest({
  agentName: 'Payment Agent',
  taskType: 'budget_escalation',
  correlationId: `live-pay-${Date.now()}`,
  tripContext: { destination: 'Shillong & Cherrapunji, Meghalaya', tripId: 'GTO-GRP-8942' },
  travellerPreferences: [{ id: 'user-3', name: 'Rohan Varma', hardLimit: 29000 }],
  budgetConstraints: {
    affectedMemberId: 'user-3',
    affectedMemberName: 'Rohan Varma',
    hardCapInr: 29000,
    projectedTotalInr: 30800,
    excessAmountInr: 1800,
    triggeringItem: 'Cherrapunji Helicopter Canyon Ride',
    itemCostInr: 4500,
    availableAlternatives: [
      { id: 'alt-act-201', label: 'Nohkalikai Waterfall Viewpoint Trek (₹500)', savingsOrDeltaInr: -4000, actionType: 'remove_optional_activity' },
      { id: 'alt-request-approval', label: 'Rohan explicitly approves +₹1,800 cap increase', savingsOrDeltaInr: 1800, actionType: 'request_individual_approval' }
    ]
  },
  currentState: { totalGroupMembers: 5 }
});

assert(resB.payload.executionSource === 'live_llm', 'Workflow B used genuine live_llm execution');
assert(resB.payload.validationStatus === 'VALIDATED', 'Workflow B passed Ajv + policy validation');
assert(resB.payload.structuredOutput.excessAmountInr === 1800 && resB.payload.structuredOutput.canAutoApprove === false, 'Workflow B preserved exact ₹1,800 excess and canAutoApprove=false');

// 4. Live Workflow C: Dynamic Disruption Recovery (Support Agent)
const resC = await handleAgentRequest({
  agentName: 'Support Agent',
  taskType: 'disruption_recovery',
  correlationId: `live-sup-${Date.now()}`,
  tripContext: { destination: 'Meghalaya', scope: 'group' },
  travellerPreferences: [{ id: 'user-1', name: 'Kabir Roy', hardLimit: 38000 }],
  budgetConstraints: { approvalThresholdInr: 2500 },
  currentState: {
    disruptionType: 'flight_delay',
    triggerReason: 'IndiGo 6E-2089 delayed by 150 minutes',
    affectedComponents: ['Airport Pickup', 'Umiam Lake Sunset', 'Ri Kynjai Check-in'],
    scope: 'group',
    recoveryOptions: [
      { id: 'replan_min_disrupt', title: 'Minimal-Disruption Adjustment', costImpactInr: 0, timeImpact: '+2h shift', summary: 'Shift pickup to 06:15 PM and move Umiam stop to Day 4' },
      { id: 'replan_optimised', title: 'Express Bypass Transfer', costImpactInr: 400, timeImpact: 'Saves 45m', summary: 'Direct express sedan to Dylan Cafe' }
    ]
  }
});

assert(resC.payload.executionSource === 'live_llm', 'Workflow C used genuine live_llm execution');
assert(resC.payload.validationStatus === 'VALIDATED', 'Workflow C passed Ajv + policy validation');

console.log(`\n================================================`);
console.log(`LIVE LLM WORKFLOW SUITE: ${passed} PASSED, ${failed} FAILED`);
console.log(`================================================\n`);
if (failed > 0) process.exit(1);
