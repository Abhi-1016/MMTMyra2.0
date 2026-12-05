// js/agentic/catalog.js - Read-only synthetic inventory and seed travellers used by the agents.
// Everything here is SYNTHETIC demo data (mock inventory, fictional travellers). Agents may only reference ids that exist here.

import {
  GTO_MEMBERS, GTO_PHONE_DIRECTORY, GROUP_FLIGHT_BUNDLES_BY_AIRPORT, LOCATION_HOTEL_OPTIONS,
  SIGHTSEEING_CAB_FLEET, PREBOOKABLE_ACTIVITIES, CANDIDATE_ACTIVITIES, DESTINATION_PACKAGES,
  DISRUPTION_SCENARIOS, REPLAN_OPTIONS_MATRIX, CALENDAR_SLOTS_DATA
} from '../trip-data.js';
import { parseTime12h } from './rule-engine.js';

export const DATA_LABEL = 'synthetic';

export function buildCatalog() {
  const flights = GROUP_FLIGHT_BUNDLES_BY_AIRPORT.DEL.map(f => ({
    id: f.id, airline: f.airline, flightNo: f.flightNo, outboundTimes: f.outboundTimes, returnTimes: f.returnTimes,
    departureMinutes: parseTime12h(f.outboundTimes), farePerPersonPaise: f.farePerPerson * 100
  }));
  const hotels = LOCATION_HOTEL_OPTIONS.flatMap((loc, locIdx) => loc.hotels.map(h => ({
    id: h.id, name: h.name, locationIndex: locIdx, costPerPersonPaise: h.costPerPerson * 100
  })));
  const cabs = SIGHTSEEING_CAB_FLEET.map(c => ({ id: c.id, name: c.model || c.name, costPerPersonPaise: c.costPerPerson * 100 }));
  const prebookActivities = PREBOOKABLE_ACTIVITIES.map(a => ({ id: a.id, title: a.title, costPerPersonPaise: a.costPerPerson * 100 }));
  const dayActivities = Object.entries(CANDIDATE_ACTIVITIES).flatMap(([day, list]) => list.map(a => ({
    id: a.id, day: Number(day), title: a.title, costPerPersonPaise: (a.cost || 0) * 100, vegSafe: a.vegSafe !== false,
    category: a.category, defaultSelected: !!a.defaultSelected
  })));
  const destinations = Object.entries(DESTINATION_PACKAGES).map(([id, d]) => ({
    id, name: d.destination, title: d.title, budgetMinPaise: d.budgetMin * 100, budgetMaxPaise: d.budgetMax * 100,
    tags: inferTags(id)
  }));
  const calendarDates = (CALENDAR_SLOTS_DATA['win-1'] || []).map(s => s.dateKey);
  const disruptions = DISRUPTION_SCENARIOS.map(d => ({ id: d.id, title: d.title, severity: d.severity, affectedMemberId: d.affectedMemberId, options: d.options, rippleImpact: d.rippleImpact }));
  const recoveryOptions = Object.values(REPLAN_OPTIONS_MATRIX).map(o => ({ id: o.id, title: o.title, costPerPersonPaise: (o.costNum || 0) * 100, description: o.description }));
  return { flights, hotels, cabs, prebookActivities, dayActivities, destinations, calendarDates, disruptions, recoveryOptions };
}

function inferTags(id) {
  return ({
    meghalaya: ['nature', 'waterfalls', 'trekking', 'culture'],
    goa: ['beach', 'nightlife', 'food', 'relaxation'],
    kashmir: ['mountains', 'snow', 'nature', 'relaxation'],
    kerala: ['backwaters', 'nature', 'food', 'relaxation']
  })[id] || [];
}

// Seed: five synthetic friends for the repeatable demonstration scenario (§17).
export function seedTravellers() {
  const interests = {
    'user-1': ['nature', 'trekking', 'culture'],
    'user-2': ['nature', 'food', 'relaxation'],
    'user-3': ['nature', 'waterfalls'],
    'user-4': ['culture', 'food', 'beach'],
    'user-5': ['nature', 'relaxation', 'food']
  };
  const availability = {
    'user-1': ['2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19', '2026-10-20'],
    'user-2': ['2026-10-15', '2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19', '2026-10-20'],
    'user-3': ['2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19', '2026-10-20', '2026-10-21'],
    'user-4': ['2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19', '2026-10-20'],
    'user-5': ['2026-10-15', '2026-10-16', '2026-10-17', '2026-10-18', '2026-10-19']
  };
  const base = GTO_MEMBERS.map(m => ({
    id: m.id, name: m.name, role: m.role === 'Trip Admin' ? 'admin' : 'member',
    spendingCapPaise: m.hardLimit * 100, preferredBudgetPaise: m.prefBudget * 100,
    diet: m.diet, hardConstraintNotes: m.hardConstraints || [],
    hardConstraints: m.id === 'user-3' ? { earliestDay1DepartureMinutes: 12 * 60 } : {}
  }));
  const aditi = GTO_PHONE_DIRECTORY['9876543210'];
  base.push({
    id: 'user-5', name: aditi.name, role: 'member', spendingCapPaise: 25000 * 100, preferredBudgetPaise: 22000 * 100,
    diet: 'Vegan', hardConstraintNotes: ['Strict vegan meals', 'Hard spending cap ₹25,000'], hardConstraints: {}
  });
  return base.map(t => ({
    ...t, interests: interests[t.id] || [], availableDates: availability[t.id] || [],
    invitation: t.id === 'user-5' ? 'pending' : 'accepted', interpretationConfirmed: false, dataLabel: DATA_LABEL
  }));
}

export function seedOperationsUser() {
  return { id: 'user-ops', name: 'Operations Desk (Simulated)', role: 'operations' };
}
