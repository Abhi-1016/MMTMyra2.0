// scratch/test-full-agentic-journey.js
// Automated verification script for the full 9-step Group Trip Orchestrator agentic journey

import { tripState } from '../js/trip-state.js';
import { 
  INTERCITY_TRANSIT_MODES, 
  LOCATION_HOTEL_OPTIONS, 
  SIGHTSEEING_CAB_FLEET, 
  PREBOOKABLE_ACTIVITIES 
} from '../js/trip-data.js';

function assert(condition, message) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${message}`);
    process.exit(1);
  }
  console.log(`✓ ${message}`);
}

console.log("=== STARTING FULL AGENTIC JOURNEY VERIFICATION ===");

// 1. Verify Data Constants
assert(Array.isArray(INTERCITY_TRANSIT_MODES) && INTERCITY_TRANSIT_MODES.length === 3, "Intercity transit modes (Flight, Train, SUV) loaded");
assert(Array.isArray(LOCATION_HOTEL_OPTIONS) && LOCATION_HOTEL_OPTIONS.length === 2, "Location hotel options for Shillong (Loc 1) and Cherrapunji (Loc 2) loaded");
assert(LOCATION_HOTEL_OPTIONS[0].hotels.length === 3, "Location 1 has 3 curated hotels");
assert(LOCATION_HOTEL_OPTIONS[1].hotels.length === 3, "Location 2 has 3 curated hotels");
assert(Array.isArray(SIGHTSEEING_CAB_FLEET) && SIGHTSEEING_CAB_FLEET.length === 3, "Sightseeing cab fleet options loaded");
assert(Array.isArray(PREBOOKABLE_ACTIVITIES) && PREBOOKABLE_ACTIVITIES.length === 4, "Prebookable activities loaded");

// 2. Initial State Verification
assert(tripState.state.itinerarySubStep === 'macro_overview', "Initial substep is macro_overview");
assert(tripState.state.maxUnlockedSubStep >= 1, "Initial maxUnlockedSubStep is at least 1");

// 3. Advance Step 1 -> Step 2
tripState.advanceFromMacroOverview();
assert(tripState.state.itinerarySubStep === 'activities_selection', "Advanced to Step 2: activities_selection");
assert(tripState.state.maxUnlockedSubStep >= 2, "Step 2 unlocked");

// 4. Advance Step 2 -> Step 3
tripState.synthesizeDayItinerary(2);
assert(tripState.state.itinerarySubStep === 'itinerary_schedule', "Advanced to Step 3: itinerary_schedule");
assert(tripState.state.maxUnlockedSubStep >= 3, "Step 3 unlocked");

// 5. Advance Step 3 -> Step 4
tripState.advanceFromScheduleToCuisines();
assert(tripState.state.itinerarySubStep === 'cuisines_markets', "Advanced to Step 4: cuisines_markets");
assert(tripState.state.maxUnlockedSubStep >= 4, "Step 4 unlocked");

// 6. Advance Step 4 -> Step 5 (Approve & Proceed to Group Wallet)
tripState.approveItineraryAndProceedToBooking();
assert(tripState.state.itinerarySubStep === 'wallet_accounts', "Advanced to Step 5: wallet_accounts");
assert(tripState.state.maxUnlockedSubStep >= 5, "Step 5 unlocked");

// Each member individually approves their own Group Wallet share (Decision Rights)
tripState.state.members.forEach(m => tripState.depositMemberWalletContribution(m.id, null, m.id));
tripState.authorizeAllWalletAccounts();
assert(tripState.state.walletAccounts.every(a => a.grantStatus === 'authorized'), "All 4 members individually authorized Group Wallet vaults");
const initialDeposit = tripState.state.walletAccounts[0].initialDeposit;
assert(initialDeposit === 22000, "Initial member vault deposit is ₹22,000");

// 7. Advance Step 5 -> Step 6 (Transit Booking)
tripState.advanceFromWalletToFlights();
assert(tripState.state.itinerarySubStep === 'transit_booking', "Advanced to Step 6: transit_booking");
assert(tripState.state.maxUnlockedSubStep >= 6, "Step 6 unlocked");

// Test Multi-Modal Transit Mode Selection
tripState.selectTransitMode('train');
assert(tripState.state.selectedTransitMode === 'train', "Selected train transit mode");
tripState.selectTransitMode('flight');
assert(tripState.state.selectedTransitMode === 'flight', "Selected flight transit mode");

// Test Flight Airport Selection & Voting
tripState.setOriginAirport('DEL');
assert(tripState.state.originAirport === 'DEL', "Origin airport set to DEL");
tripState.castFlightVote('user_kabir', 'flight_indigo_noon');
assert(tripState.state.flightVotes['user_kabir'] === 'flight_indigo_noon', "Kabir voted for flight_indigo_noon");

// Re-confirm individual payment shares after transit mode change (Approval Invalidation Rule)
tripState.state.members.forEach(m => tripState.depositMemberWalletContribution(m.id, null, m.id));
// Execute Autonomous Flight Booking via Group Wallet
tripState.executeAgenticFlightBooking();
assert(tripState.state.isFlightBooked === true, "Flight booked successfully");
assert(typeof tripState.state.flightBookingPnr === 'string' && tripState.state.flightBookingPnr.startsWith('GTO-6E-'), "Flight PNR generated");
assert(tripState.state.walletAccounts[0].spent === 8900, "Group Wallet vault debited ₹8,900 for flight");
assert(tripState.state.walletAccounts[0].balance === 13100, "Group Wallet vault balance is ₹13,100");
assert(tripState.state.itinerarySubStep === 'hotels_booking', "Auto-advanced to Step 7: hotels_booking");
assert(tripState.state.maxUnlockedSubStep >= 7, "Step 7 unlocked");

// 8. Test Step 7: Location-Wise Hotels Studio
assert(tripState.state.activeHotelLocationIdx === 0, "Active hotel location is Location 1 (Shillong & Umiam)");

// Test Voting & Meal Plan Selection for Location 1 (index 0)
tripState.castHotelVote(0, 'user_kabir', 'htl-shl-rikynjai');
assert(tripState.state.hotelVotesByLocation[0]['user_kabir'] === 'htl-shl-rikynjai', "Kabir voted for Ri Kynjai for Location 1");

tripState.selectMealPlanForLocation(0, 'MAP');
assert(tripState.state.selectedMealPlanByLocation[0] === 'MAP', "Selected MAP meal plan for Location 1");

// Execute Group Wallet Booking for Location 1
tripState.executeAgenticHotelLocationBooking(0);
assert(!!tripState.state.bookedHotelsByLocation[0], "Location 1 (Shillong & Umiam) booked");
assert(tripState.state.activeHotelLocationIdx === 1, "Auto-advanced to Location 2 (Cherrapunji Sohra)");
const spentAfterLoc1 = tripState.state.walletAccounts[0].spent;
const loc1Cost = tripState.state.bookedHotelsByLocation[0].costPerPerson;
assert(spentAfterLoc1 === 8900 + loc1Cost, `Group Wallet vault debited ₹${loc1Cost} for Location 1`);

// Test Location 2 (Cherrapunji, index 1) Voting & Booking
tripState.castHotelVote(1, 'user_priya', 'htl-ch-polo');
assert(tripState.state.hotelVotesByLocation[1]['user_priya'] === 'htl-ch-polo', "Priya voted for Polo Orchid for Location 2");

tripState.selectMealPlanForLocation(1, 'CP');
tripState.executeAgenticHotelLocationBooking(1);
assert(!!tripState.state.bookedHotelsByLocation[1], "Location 2 (Cherrapunji) booked");
assert(tripState.state.itinerarySubStep === 'cab_booking', "Auto-advanced to Step 8: cab_booking after both locations completed");
assert(tripState.state.maxUnlockedSubStep >= 8, "Step 8 unlocked");

// 9. Test Step 8: Sightseeing Cab / Bus Fleet Studio
assert(tripState.state.selectedCabId === 'cab-innova-crysta', "Default cab is Innova Crysta recommended for 4 pax");
tripState.selectCabVehicle('cab-force-urbania');
assert(tripState.state.selectedCabId === 'cab-force-urbania', "Switched to Force Urbania");
tripState.selectCabVehicle('cab-innova-crysta');
assert(tripState.state.selectedCabId === 'cab-innova-crysta', "Switched back to Innova Crysta");

// Execute Group Wallet Booking for Sightseeing Cab
tripState.executeAgenticCabBooking();
assert(tripState.state.isCabBooked === true, "Sightseeing cab booked");
assert(typeof tripState.state.cabBookingPnr === 'string' && tripState.state.cabBookingPnr.startsWith('GTO-CAB-'), "Cab booking PNR generated");
assert(tripState.state.itinerarySubStep === 'activities_prebook', "Auto-advanced to Step 9: activities_prebook");
assert(tripState.state.maxUnlockedSubStep >= 9, "Step 9 unlocked");
const cabCost = 3200; // Innova Crysta costPerPerson
const spentAfterCab = tripState.state.walletAccounts[0].spent;
assert(spentAfterCab === 8900 + loc1Cost + tripState.state.bookedHotelsByLocation[1].costPerPerson + cabCost, "Group Wallet vault debited for Innova Crysta");

// 10. Test Step 9: Individual Activity Pre-Booking
assert(tripState.state.selectedPrebookActivityIds.length === 3, "Default 3 prebookable activities selected");
const firstActId = tripState.state.selectedPrebookActivityIds[0];
tripState.togglePrebookActivity(firstActId);
assert(tripState.state.selectedPrebookActivityIds.length === 2, "Toggled off one activity");
tripState.togglePrebookActivity(firstActId);
assert(tripState.state.selectedPrebookActivityIds.length === 3, "Toggled back on activity");

// Execute Pre-Booking via Group Wallet
tripState.executeAgenticActivityPrebooking();
assert(tripState.state.isActivitiesPrebooked === true, "Activity passes pre-booked");
assert(typeof tripState.state.activitiesPnr === 'string' && tripState.state.activitiesPnr.startsWith('GTO-ACT-'), "Activity passes PNR generated");

const finalSpent = tripState.state.walletAccounts[0].spent;
const finalBalance = tripState.state.walletAccounts[0].balance;
assert(finalBalance === 22000 - finalSpent, `Remaining balance correctly computed: ₹${finalBalance}`);

// 11. Test Universal Skip Capability across all stages
console.log("\n--- TESTING UNIVERSAL SKIP CAPABILITY ---");
const freshState = new (tripState.constructor)();
freshState.advanceFromMacroOverview();
freshState.synthesizeDayItinerary(2);
freshState.advanceFromScheduleToCuisines();
freshState.approveItineraryAndProceedToBooking();
freshState.authorizeAllWalletAccounts();
freshState.advanceFromWalletToFlights();

// Skip Flight
freshState.skipFlightBooking();
assert(freshState.state.isFlightSkipped === true, "Transit/Flight booking skipped by admin");
assert(freshState.state.itinerarySubStep === 'hotels_booking', "Moved to hotels_booking after flight skip");

// Skip Location 1 Hotel
freshState.skipHotelLocationBooking(0);
assert(freshState.state.skippedHotelsByLocation[0] === true, "Location 1 skipped");
assert(freshState.state.activeHotelLocationIdx === 1, "Moved to Location 2");

// Skip Location 2 Hotel
freshState.skipHotelLocationBooking(1);
assert(freshState.state.skippedHotelsByLocation[1] === true, "Location 2 skipped");
assert(freshState.state.itinerarySubStep === 'cab_booking', "Moved to cab_booking after all hotels skipped");

// Skip Cab
freshState.skipCabBooking();
assert(freshState.state.isCabSkipped === true, "Cab booking skipped");
assert(freshState.state.itinerarySubStep === 'activities_prebook', "Moved to activities_prebook after cab skip");

// Skip Activity Passes
freshState.skipActivityPrebooking();
assert(freshState.state.isActivitiesSkipped === true, "Activity passes skipped");
assert(freshState.state.walletAccounts[0].spent === 0, "Group Wallet deductions remain exactly ₹0 when all steps are skipped");
assert(freshState.state.walletAccounts[0].balance === 22000, "Group Wallet balance remains ₹22,000 intact");

console.log("\n🎉 ALL 32 VERIFICATION ASSERTIONS PASSED PERFECTLY!");

