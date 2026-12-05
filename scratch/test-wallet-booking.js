// scratch/test-wallet-booking.js - Verification of Group Wallet Accounts & Agentic Booking
import { tripState } from '../js/trip-state.js';

console.log('=== RUNNING TESTS: WALLET ACCOUNTS & AGENTIC BOOKING ===\n');

// 1. Initial State & Progression to Step 4
console.log('--- TEST 1: Step Progression to Step 4 ---');
console.log('Initial subStep:', tripState.state.itinerarySubStep);
console.log('Initial maxUnlockedSubStep:', tripState.state.maxUnlockedSubStep);

tripState.advanceFromMacroOverview(); // 1 -> 2
console.log('After Step 1, maxUnlockedSubStep:', tripState.state.maxUnlockedSubStep);

tripState.synthesizeDayItinerary(2); // 2 -> 3
console.log('After Step 2, maxUnlockedSubStep:', tripState.state.maxUnlockedSubStep);

tripState.advanceFromScheduleToCuisines(); // 3 -> 4
console.log('After Step 3, maxUnlockedSubStep:', tripState.state.maxUnlockedSubStep);

// 2. Admin Itinerary Approval -> Step 5 (Group Wallet Accounts)
console.log('\n--- TEST 2: Admin Itinerary Approval -> Step 5 (Group Wallet Accounts) ---');
tripState.approveItineraryAndProceedToBooking();
console.log('Current subStep (expected wallet_accounts):', tripState.state.itinerarySubStep);
console.log('maxUnlockedSubStep (expected 5):', tripState.state.maxUnlockedSubStep);

if (tripState.state.itinerarySubStep !== 'wallet_accounts') {
  throw new Error(`Expected subStep to be 'wallet_accounts', got ${tripState.state.itinerarySubStep}`);
}
if (tripState.state.maxUnlockedSubStep !== 5) {
  throw new Error(`Expected maxUnlockedSubStep to be 5, got ${tripState.state.maxUnlockedSubStep}`);
}

// 3. Group Wallet Accounts & Simulated Payment Gateway Delegation
console.log('\n--- TEST 3: Group Wallet Vault Authorization & Ledgers ---');
const accounts = tripState.state.walletAccounts;
console.log('Total member vaults:', accounts.length);
accounts.forEach(a => {
  console.log(`- ${a.memberName}: Deposit ₹${a.initialDeposit}, Balance ₹${a.balance}, Token: ${a.walletToken}, Status: ${a.grantStatus}`);
  if (!a.walletToken.startsWith('gw_sim_')) throw new Error(`Invalid token format for ${a.memberName}`);
});

// Authorize individual member
tripState.authorizeWalletDeposit('user-1');
console.log('After Kabir deposit, Kabir status:', tripState.state.walletAccounts.find(a => a.memberId === 'user-1').grantStatus);

// Authorize all members
tripState.state.members.forEach(m => tripState.depositMemberWalletContribution(m.id, null, m.id));
tripState.authorizeAllWalletAccounts();
const allAuthorized = tripState.state.walletAccounts.every(a => a.grantStatus === 'authorized');
console.log('All members authorized?:', allAuthorized);
if (!allAuthorized) throw new Error('Not all members were authorized');

// 4. Advance to Step 6 (Flight Booking)
console.log('\n--- TEST 4: Advance to Step 6 (Flight Booking) ---');
tripState.advanceFromWalletToFlights();
console.log('Current subStep (expected flight_booking):', tripState.state.itinerarySubStep);
console.log('maxUnlockedSubStep (expected 6):', tripState.state.maxUnlockedSubStep);

if (tripState.state.itinerarySubStep !== 'transit_booking' && tripState.state.itinerarySubStep !== 'flight_booking') {
  throw new Error(`Expected transit_booking, got ${tripState.state.itinerarySubStep}`);
}

// 5. Origin Airport Switching
console.log('\n--- TEST 5: Airport Selection & Flight Bundles ---');
console.log('Initial origin airport:', tripState.state.originAirport);
console.log('Initial top flight:', tripState.state.flightOptions[0].airline, tripState.state.flightOptions[0].outboundFlight);

tripState.setOriginAirport('BLR');
console.log('Updated origin airport:', tripState.state.originAirport);
console.log('BLR top flight:', tripState.state.flightOptions[0].airline, tripState.state.flightOptions[0].outboundFlight);
if (tripState.state.originAirport !== 'BLR') throw new Error('Failed to update origin airport');

// Switch back to DEL
tripState.setOriginAirport('DEL');
console.log('Reset origin airport to DEL:', tripState.state.originAirport);

// 6. Flight Voting & Consensus
console.log('\n--- TEST 6: Group Flight Voting & Consensus ---');
const bestFlight = tripState.state.flightOptions.find(f => f.isRecommended);
const altFlight = tripState.state.flightOptions.find(f => !f.isRecommended);

tripState.castFlightVote('user-1', bestFlight.id);
tripState.castFlightVote('user-2', bestFlight.id);
tripState.castFlightVote('user-3', bestFlight.id);
tripState.castFlightVote('user-4', altFlight.id);

console.log('Votes cast:', tripState.state.flightVotes);
console.log('Selected consensus flight:', tripState.state.selectedFlightId);
if (tripState.state.selectedFlightId !== bestFlight.id) throw new Error('Consensus flight should be the best flight');

// 7. Autonomous Agentic Flight Booking with Group Wallet Deductions
console.log('\n--- TEST 7: Autonomous Agentic Flight Booking & Group Wallet Deductions ---');
const farePerHead = bestFlight.farePerPerson;
const kabirPreFlightBalance = tripState.state.walletAccounts.find(a => a.memberId === 'user-1').balance;
console.log('Pre-flight Kabir balance:', kabirPreFlightBalance);
console.log('Flight fare per head to deduct:', farePerHead);

tripState.executeAgenticFlightBooking();

const kabirPostFlight = tripState.state.walletAccounts.find(a => a.memberId === 'user-1');
console.log('Post-flight Kabir balance:', kabirPostFlight.balance);
console.log('Post-flight Kabir spent:', kabirPostFlight.spent);
console.log('Flight PNR generated:', tripState.state.flightBookingPnr);
console.log('isFlightBooked:', tripState.state.isFlightBooked);
console.log('Current subStep (expected hotels_booking):', tripState.state.itinerarySubStep);
console.log('maxUnlockedSubStep (expected 7):', tripState.state.maxUnlockedSubStep);

if (kabirPostFlight.balance !== (kabirPreFlightBalance - farePerHead)) {
  throw new Error(`Balance deduction incorrect: expected ${kabirPreFlightBalance - farePerHead}, got ${kabirPostFlight.balance}`);
}
if (!tripState.state.isFlightBooked) throw new Error('Flight booking flag not set');
if (tripState.state.itinerarySubStep !== 'hotels_booking') throw new Error('Did not advance to hotels_booking');

// 8. Step 7: Hotel Booking with Group Wallet Deduction
console.log('\n--- TEST 8: Hotel Booking Execution & Final Ledger ---');
const kabirPreHotelBalance = kabirPostFlight.balance;
tripState.executeAgenticHotelLocationBooking(0);

const kabirFinal = tripState.state.walletAccounts.find(a => a.memberId === 'user-1');
console.log('Post-hotel Kabir balance:', kabirFinal.balance);
console.log('Post-hotel Kabir total spent:', kabirFinal.spent);
console.log('Kabir deduction ledger:', kabirFinal.deductions);

if (kabirFinal.balance >= kabirPreHotelBalance) {
  throw new Error(`Hotel balance deduction did not decrease balance: was ${kabirPreHotelBalance}, got ${kabirFinal.balance}`);
}

// 9. Skip Flight Booking Verification
console.log('\n--- TEST 9: Skip Flight Booking Path ---');
// Reset to transit booking
tripState.setItinerarySubStep('transit_booking');
tripState.skipFlightBooking();
console.log('After skip, isFlightSkipped:', tripState.state.isFlightSkipped);
console.log('After skip, current subStep:', tripState.state.itinerarySubStep);
if (!tripState.state.isFlightSkipped) throw new Error('Flight skip flag not set');
if (tripState.state.itinerarySubStep !== 'hotels_booking') throw new Error('Skip did not transition to hotels_booking');

console.log('\n✅ ALL WALLET ACCOUNTS & AGENTIC BOOKING TESTS PASSED!');
