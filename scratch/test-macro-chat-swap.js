// scratch/test-macro-chat-swap.js - Unit tests for chat-based day swapping with Orchestrator

import { tripState } from '../js/trip-state.js';

function assert(condition, message) {
  if (!condition) {
    console.error(`❌ FAIL: ${message}`);
    process.exit(1);
  }
  console.log(`✓ ${message}`);
}

console.log('=== RUNNING TESTS: CHAT-BASED DAY SWAPPING WITH GTO ===\n');

// Reset to initial baseline
tripState.resetMacroDaysToRecommended();

const initialDay1Title = tripState.state.macroDays[0].title;
const initialDay2Title = tripState.state.macroDays[1].title;
const initialDay3Title = tripState.state.macroDays[2].title;
const initialDay4Title = tripState.state.macroDays[3].title;

// --- TEST 1: Direct Intent Parser Unit Tests ---
console.log('--- TEST 1: parseDaySwapIntent unit checks ---');

const intent1 = tripState.parseDaySwapIntent('@Orchestrator swap Day 2 and Day 3');
assert(intent1 && intent1.isSwapIntent, 'Intent 1 is swap intent');
assert(intent1.dayA === 2 && intent1.dayB === 3, 'Intent 1 correctly parsed Day 2 and Day 3');
assert(intent1.idxA === 1 && intent1.idxB === 2, 'Intent 1 indices 1 and 2');

const intent2 = tripState.parseDaySwapIntent('@orchestrator switch day 1 with day 4');
assert(intent2.dayA === 1 && intent2.dayB === 4, 'Intent 2 correctly parsed Day 1 and Day 4');

const intent3 = tripState.parseDaySwapIntent('@orchestrator swap 2 and 3');
assert(intent3.dayA === 2 && intent3.dayB === 3, 'Intent 3 correctly parsed numeric pair 2 and 3');

const intent4 = tripState.parseDaySwapIntent('@Orchestrator swap second day and third day');
assert(intent4.dayA === 2 && intent4.dayB === 3, 'Intent 4 correctly parsed ordinals second and third day');

const intent5 = tripState.parseDaySwapIntent('@Orchestrator swap Cherrapunji and Dawki');
assert(intent5.dayA === 2 && intent5.dayB === 3, 'Intent 5 correctly parsed destination names Cherrapunji and Dawki');

const intentMissing = tripState.parseDaySwapIntent('@Orchestrator can you swap the days?');
assert(intentMissing && intentMissing.isSwapIntent && intentMissing.dayA === null, 'Swap intent without specific days detected');

// --- TEST 2: Direct swapMacroDays Logic ---
console.log('\n--- TEST 2: swapMacroDays direct execution ---');
const swapRes = tripState.swapMacroDays(1, 2); // Swap Day 2 and Day 3
assert(swapRes === true, 'swapMacroDays(1, 2) succeeded');
assert(tripState.state.macroDays[1].title === initialDay3Title, 'Day 2 is now Dawki (was Day 3)');
assert(tripState.state.macroDays[2].title === initialDay2Title, 'Day 3 is now Cherrapunji (was Day 2)');
assert(tripState.state.macroDays[0].title === initialDay1Title, 'Day 1 unchanged');
assert(tripState.state.macroDays[3].title === initialDay4Title, 'Day 4 unchanged');
assert(tripState.state.macroDays[1].dayNum === 2, 'Day 2 dayNum is re-indexed to 2');
assert(tripState.state.macroDays[2].dayNum === 3, 'Day 3 dayNum is re-indexed to 3');
assert(tripState.state.itinerary[1].title.includes(initialDay3Title.split('—')[0].trim()), 'Full itinerary Day 2 matches Dawki');
assert(tripState.state.itinerary[2].title.includes(initialDay2Title.split('—')[0].trim()), 'Full itinerary Day 3 matches Cherrapunji');
assert(tripState.state.lastSwappedDays[0] === 1 && tripState.state.lastSwappedDays[1] === 2, 'lastSwappedDays tracked');

// Restore
tripState.resetMacroDaysToRecommended();
assert(tripState.state.macroDays[1].title === initialDay2Title, 'Day 2 restored to Cherrapunji');
assert(tripState.state.macroDays[2].title === initialDay3Title, 'Day 3 restored to Dawki');

// --- TEST 3: sendChatMessage conversational execution ---
console.log('\n--- TEST 3: sendChatMessage with @Orchestrator swap Day 2 and Day 3 ---');
const prevMsgCount = tripState.state.chatMessages.length;
tripState.sendChatMessage('@Orchestrator swap Day 2 and Day 3');

// Give setTimeout 600ms to resolve Orchestrator's reply
setTimeout(() => {
  assert(tripState.state.chatMessages.length > prevMsgCount, 'Chat messages count increased');
  assert(tripState.state.macroDays[1].title === initialDay3Title, 'Conversational swap executed: Day 2 is now Dawki');
  assert(tripState.state.macroDays[2].title === initialDay2Title, 'Conversational swap executed: Day 3 is now Cherrapunji');

  const lastOrchestratorMsg = tripState.state.chatMessages[tripState.state.chatMessages.length - 1];
  assert(lastOrchestratorMsg.isAI === true, 'Last message is from Group Trip Orchestrator');
  assert(lastOrchestratorMsg.text.includes('Swapped Day 2') || lastOrchestratorMsg.text.includes('Shifted Day 2') || lastOrchestratorMsg.text.includes('ITINERARY'), 'Orchestrator response confirms swap');

  // --- TEST 4: Edge Cases: Out of range & Identical day ---
  console.log('\n--- TEST 4: Edge cases (out of range / identical day) ---');
  tripState.sendChatMessage('@Orchestrator swap Day 2 and Day 8');
  setTimeout(() => {
    const errorMsg = tripState.state.chatMessages[tripState.state.chatMessages.length - 1];
    assert(errorMsg.text.includes('4 days'), 'Polite error response for Day 8 out of bounds');

    tripState.sendChatMessage('@Orchestrator swap Day 2 and Day 2');
    setTimeout(() => {
      const sameDayMsg = tripState.state.chatMessages[tripState.state.chatMessages.length - 1];
      assert(sameDayMsg.text.includes('already in that position') || sameDayMsg.text.includes('already selected'), 'Response for identical day handles gracefully');

      console.log('\n🎉 ALL CHAT-BASED DAY SWAPPING AND ITINERARY TESTS PASSED!');
      process.exit(0);
    }, 600);
  }, 600);
}, 600);
