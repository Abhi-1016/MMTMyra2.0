// scratch/test-enhancements-round3.js
import { tripState } from '../js/trip-state.js';

console.log('=== RUNNING VERIFICATION FOR USER REQUEST ROUND 3 ===');

// TEST 1: Split Screen Width Adjustment (Requirement 1)
console.log('\n--- TEST 1: Adjustable Chat & Preview Widths ---');
console.log('Initial splitPaneWidth:', tripState.state.splitPaneWidth);
tripState.setSplitPaneWidth(320); // 30% preset
console.log('After 30% ratio:', tripState.state.splitPaneWidth);
if (tripState.state.splitPaneWidth !== 320) throw new Error('Failed to set 320px');

tripState.setSplitPaneWidth(500); // 50% preset
console.log('After 50% ratio:', tripState.state.splitPaneWidth);
if (tripState.state.splitPaneWidth !== 500) throw new Error('Failed to set 500px');

// Clamping test
tripState.setSplitPaneWidth(150);
console.log('Clamped min width (expected >= 260):', tripState.state.splitPaneWidth);
if (tripState.state.splitPaneWidth < 260) throw new Error('Min clamping failed');

// TEST 2: Sequential Step Locking & Highlighting (Requirement 2)
console.log('\n--- TEST 2: Sequential Step Locking ---');
console.log('Initial maxUnlockedSubStep:', tripState.state.maxUnlockedSubStep);
if (tripState.state.maxUnlockedSubStep !== 1) throw new Error('Initial maxUnlockedSubStep should be 1');

// Attempt to skip to step 3 directly (should be blocked)
const jumped = tripState.setItinerarySubStep('itinerary_schedule');
console.log('Attempted jump to Step 3 before completing Step 1 & 2. Allowed?', jumped);
if (jumped) throw new Error('Should NOT allow skipping ahead!');

// Step 1: Complete and advance
console.log('Advancing from Step 1 (macro_overview)...');
tripState.advanceFromMacroOverview();
console.log('After Step 1 completion, maxUnlockedSubStep:', tripState.state.maxUnlockedSubStep);
console.log('Current itinerarySubStep:', tripState.state.itinerarySubStep);
if (tripState.state.maxUnlockedSubStep !== 2) throw new Error('maxUnlockedSubStep should be 2');
if (tripState.state.itinerarySubStep !== 'activities_selection') throw new Error('Should be in activities_selection');

// Step 2: Synthesize activities
console.log('Synthesizing Day 2 activities in Step 2...');
tripState.synthesizeDayItinerary(2);
console.log('After Day 2 synthesis, maxUnlockedSubStep:', tripState.state.maxUnlockedSubStep);
console.log('Current itinerarySubStep:', tripState.state.itinerarySubStep);
if (tripState.state.maxUnlockedSubStep !== 3) throw new Error('maxUnlockedSubStep should be 3');
if (tripState.state.itinerarySubStep !== 'itinerary_schedule') throw new Error('Should be in itinerary_schedule');

// Step 3: Advance to cuisines
console.log('Advancing from Step 3 (itinerary_schedule)...');
tripState.advanceFromScheduleToCuisines();
console.log('After Step 3 completion, maxUnlockedSubStep:', tripState.state.maxUnlockedSubStep);
console.log('Current itinerarySubStep:', tripState.state.itinerarySubStep);
if (tripState.state.maxUnlockedSubStep !== 4) throw new Error('maxUnlockedSubStep should be 4');
if (tripState.state.itinerarySubStep !== 'cuisines_markets') throw new Error('Should be in cuisines_markets');

// TEST 3: Cuisines & Markets Itinerary Incorporation (Requirement 3)
console.log('\n--- TEST 3: Cuisines & Markets Live Itinerary Integration ---');
const jadoh = tripState.state.localCuisinesAndMarkets[0]; // Day 1 Khasi Jadoh
console.log('Adding cuisine to Day 1:', jadoh.title);
tripState.addCuisineOrMarketToDayItinerary(jadoh.id);

const bestFit1 = tripState.getBestFitForCuisine(jadoh);
const day1 = tripState.state.itinerary[bestFit1.targetDay - 1];
const addedStop = day1.stops.find(s => s.flavourId === jadoh.id);
console.log(`Day ${bestFit1.targetDay} stops count:`, day1.stops.length);
console.log('Found added flavour stop in Day 1 itinerary:', !!addedStop);
console.log('Time slot assigned:', addedStop?.time);
console.log('Stop title:', addedStop?.title);
if (!addedStop) throw new Error('Cuisine stop was not added to itinerary!');

const tea = tripState.state.localCuisinesAndMarkets[5]; // Day 2 High-Tea (flavour-6)
console.log('Adding high-tea to Day 2:', tea.title);
tripState.addCuisineOrMarketToDayItinerary(tea.id);
const bestFit2 = tripState.getBestFitForCuisine(tea);
const day2 = tripState.state.itinerary[bestFit2.targetDay - 1];
const addedTeaStop = day2.stops.find(s => s.flavourId === tea.id);
console.log('Found added tea stop in Day 2 itinerary:', !!addedTeaStop);
if (!addedTeaStop) throw new Error('Tea stop was not added to Day 2 itinerary!');

// Step 4 Completion -> Step 5 (Scoped Booking)
console.log('Approving Final Plan and advancing to Step 5...');
tripState.approveItineraryAndProceedToBooking();
console.log('After approval, maxUnlockedSubStep:', tripState.state.maxUnlockedSubStep);
console.log('Current itinerarySubStep:', tripState.state.itinerarySubStep);
if (tripState.state.maxUnlockedSubStep !== 5) throw new Error('maxUnlockedSubStep should be 5');
if (tripState.state.itinerarySubStep !== 'wallet_accounts') throw new Error('Should be in wallet_accounts');

console.log('\n✅ ALL 3 REQUIREMENTS VERIFIED SUCCESSFULLY!');

