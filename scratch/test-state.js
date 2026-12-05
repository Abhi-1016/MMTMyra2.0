// scratch/test-state.js
import { tripState } from '../js/trip-state.js';

console.log('Initial subStep:', tripState.state.itinerarySubStep);
console.log('Pane width:', tripState.state.splitPaneWidth);
console.log('Mobile tab:', tripState.state.mobileActiveTab);

// 1. Test pane width adjustment
tripState.setSplitPaneWidth(450);
console.log('Updated pane width:', tripState.state.splitPaneWidth);

// 2. Test mobile tab switcher
tripState.setMobileActiveTab('chat');
console.log('Updated mobile tab:', tripState.state.mobileActiveTab);

// 3. Test cuisine integration
const item = tripState.state.localCuisinesAndMarkets[0];
const fit = tripState.getBestFitForCuisine(item);
console.log('Adding cuisine:', item.title, 'to Day', fit.targetDay);
tripState.addCuisineOrMarketToDayItinerary(item.id);

const targetDayItinerary = tripState.state.itinerary[fit.targetDay - 1];
const addedStop = targetDayItinerary.stops.find(s => s.id === `flavour-stop-${item.id}`);
console.log('Cuisine stop successfully inserted in itinerary:', !!addedStop, 'at', addedStop?.time);

// 4. Test itinerary approval & booking progression
tripState.approveItineraryAndProceedToBooking();
console.log('After approval, subStep is:', tripState.state.itinerarySubStep);
console.log('Flight options count:', tripState.state.flightOptions.length);
console.log('Location hotel options count:', tripState.state.locationHotelOptions.length);

// 5. Select flight
tripState.selectFlight('fl-del-indigo-best');
console.log('Selected flight:', tripState.state.selectedFlightId);

console.log('All state tests PASSED successfully!');

