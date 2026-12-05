// scratch/test-sequential-intel-calendar.mjs
import { tripState } from '../js/trip-state.js';
import { DESTINATION_PACKAGES, CALENDAR_SLOTS_DATA } from '../js/trip-data.js';
import { renderFullscreenChat } from '../js/views/fullscreen-chat.js';

console.log("=== RUNNING FULL TEST SUITE FOR SEQUENTIAL CHAT, DEST INTEL & CALENDAR SYNTHESIS ===");

// 1. Verify CALENDAR_SLOTS_DATA and DESTINATION_PACKAGES
console.log("Checking DESTINATION_PACKAGES keys:", Object.keys(DESTINATION_PACKAGES));
for (const [key, pkg] of Object.entries(DESTINATION_PACKAGES)) {
  if (!pkg.destinationIntelligence) {
    throw new Error(`Missing destinationIntelligence in pkg ${key}`);
  }
  console.log(`✓ ${key}: tagline="${pkg.destinationIntelligence.tagline}", climate=${pkg.destinationIntelligence.climateIntelligence?.length} months, altitude="${pkg.destinationIntelligence.altitude}"`);
}

if (!CALENDAR_SLOTS_DATA || Object.keys(CALENDAR_SLOTS_DATA).length < 2) {
  throw new Error("CALENDAR_SLOTS_DATA missing or empty");
}
console.log(`✓ CALENDAR_SLOTS_DATA loaded with keys: ${Object.keys(CALENDAR_SLOTS_DATA).join(', ')}.`);

// 2. Test Sequential Chat Initialization
console.log("\n--- Testing Sequential Chat Streaming ---");
tripState.openFullChat();
console.log(`Initial revealedCount: ${tripState.state.revealedMessageCount}, totalMessages: ${tripState.state.chatMessages.length}, isStreaming: ${tripState.state.isChatStreaming}`);

// Fast forward / skip animation
tripState.skipChatAnimation();
console.log(`After skipChatAnimation: revealedCount: ${tripState.state.revealedMessageCount}, isStreaming: ${tripState.state.isChatStreaming}`);
if (tripState.state.revealedMessageCount !== tripState.state.chatMessages.length) {
  throw new Error("skipChatAnimation did not reveal all messages");
}

// 3. Test Destination Switching and Dynamic Destination Intelligence
console.log("\n--- Testing Destination Switch ---");
tripState.setDestination("goa");
console.log(`After setDestination("goa"): trip.destination="${tripState.state.trip.destination}", trip.title="${tripState.state.trip.title}"`);
if (!tripState.state.trip.destination.toLowerCase().includes("goa")) {
  throw new Error("Destination did not switch to goa");
}
tripState.skipChatAnimation();

// Switch back to Meghalaya
tripState.setDestination("meghalaya");
console.log(`Switched back to Meghalaya: trip.title="${tripState.state.trip.title}"`);
tripState.skipChatAnimation();

// 4. Test Seasonal Voting & Consensus Brief Generation
console.log("\n--- Testing Seasonal Voting Consensus ---");
const winId = tripState.state.seasonalWindows[0].id;
console.log(`Voting window: ${winId} ("${tripState.state.seasonalWindows[0].title}")`);

// Vote 1: Kabir (Admin)
tripState.voteSeasonalWindow(winId, 'user-1');
console.log(`Vote 1 cast. isConsensusReached=${tripState.state.isSeasonalConsensusReached}`);

// Vote 2: Priya
tripState.voteSeasonalWindow(winId, 'user-2');
console.log(`Vote 2 cast. isConsensusReached=${tripState.state.isSeasonalConsensusReached}`);

// Vote 3: Rohan
tripState.voteSeasonalWindow(winId, 'user-3');
console.log(`Vote 3 cast. isConsensusReached=${tripState.state.isSeasonalConsensusReached}`);

// Vote 4: Ananya (Completes 4/4)
tripState.voteSeasonalWindow(winId, 'user-4');
console.log(`Vote 4 cast. isConsensusReached=${tripState.state.isSeasonalConsensusReached}`);

if (!tripState.state.isSeasonalConsensusReached) {
  throw new Error("Seasonal consensus was not reached after 4/4 votes!");
}

// Verify that Orchestrator added a consensus summary message
const lastMsg = tripState.state.chatMessages[tripState.state.chatMessages.length - 1];
console.log(`Last message sender: ${lastMsg.senderName || lastMsg.sender}`);
console.log(`Last message snippet: ${lastMsg.text.slice(0, 80)}...`);
if (!lastMsg.text.includes("VOTING SUMMARY BRIEF") && !lastMsg.text.includes("Consensus")) {
  throw new Error("Consensus brief message missing from chat!");
}

// 5. Test Admin Confirm Seasonal Window & Open Calendar
console.log("\n--- Testing Travel Window Confirmation by Admin ---");
tripState.confirmSeasonalWindow(winId);
console.log(`isSeasonalWindowConfirmed: ${tripState.state.isSeasonalWindowConfirmed}`);
console.log(`activeChatInterventionStage: ${tripState.state.activeChatInterventionStage}`);
if (!tripState.state.isSeasonalWindowConfirmed) {
  throw new Error("Travel window was not marked confirmed!");
}
if (tripState.state.activeChatInterventionStage !== 'calendar_dates') {
  throw new Error("Active intervention stage did not transition to calendar_dates");
}

// 6. Test Calendar Availability Picking & Date Synthesis
console.log("\n--- Testing Member Availability Calendar ---");
// Toggle a date for current user
const firstSlot = tripState.state.calendarSlots[0];
tripState.toggleMemberDate('mem-1', firstSlot.dateKey);
console.log(`Toggled ${firstSlot.dateKey} for mem-1. Count=${tripState.state.memberDateSelections['mem-1'].length}`);

// Record all member availabilities
tripState.recordAllMemberDates();
console.log("Recorded all member dates across all 4 travellers.");

// Check synthesis verdict
const synth = tripState.synthesizeOptimalGroupDates();
console.log(`Synthesized dates: "${synth.dates}", overlap: ${synth.overlapCount}/4 members, constraint: ${synth.constraintCheck}`);
if (!synth.dates || synth.overlapCount !== 4) {
  throw new Error("Date synthesis failed to find optimal overlapping dates!");
}

// 7. Test Admin Approve Final Dates & Unlock Itinerary Selection
console.log("\n--- Testing Admin Final Date Approval ---");
tripState.approveFinalTravelDates();
console.log(`After approval: trip.dates="${tripState.state.trip.dates}"`);
console.log(`isDecisionLocked: ${tripState.state.isDecisionLocked}`);
console.log(`activeChatInterventionStage: ${tripState.state.activeChatInterventionStage}`);
console.log(`itinerarySubStep: ${tripState.state.itinerarySubStep}`);

if (!tripState.state.isDecisionLocked) {
  throw new Error("Decision was not locked upon final date approval!");
}
if (tripState.state.itinerarySubStep !== 'macro_overview') {
  throw new Error("Did not advance to macro_overview itinerary selection!");
}

// 8. Test DOM Rendering of Fullscreen Chat
console.log("\n--- Testing DOM Rendering of fullscreen-chat.js ---");
// Create mock DOM container
const mockContainer = {
  innerHTML: '',
  querySelector: () => null,
  querySelectorAll: () => []
};

// Should render without throwing exceptions
renderFullscreenChat(mockContainer);
console.log(`Rendered HTML length: ${mockContainer.innerHTML.length} characters.`);
if (!mockContainer.innerHTML.includes("Destination Intelligence")) {
  throw new Error("Rendered HTML missing Destination Intelligence");
}
if (!mockContainer.innerHTML.includes("Review Canvas")) {
  throw new Error("Rendered HTML missing Review Canvas");
}

console.log("\n✅ ALL 8 TESTS PASSED SUCCESSFULLY!");
