// js/agents/scoring.js - Dynamic Consensus Scoring Engine (Replaces Hardcoded rawFactors)
// Separates: (1) Hard Feasibility Constraints -> pass/fail gate
//            (2) Soft Preference Scores -> dynamic weighted normalized score (0-100)

import { POLICY_CONFIG } from '../governance/policy-config.js';
import { toIntegerInr } from '../governance/policy-engine.js';

/**
 * Parse estimated cost string or number into integer INR per person.
 */
export function parseEstimatedCostInr(dest) {
  if (typeof dest.estCostInr === 'number') return toIntegerInr(dest.estCostInr);
  if (typeof dest.budgetMin === 'number' && typeof dest.budgetMax === 'number') {
    return Math.round((dest.budgetMin + dest.budgetMax) / 2);
  }
  const match = String(dest.estCost || '').replace(/,/g, '').match(/(\d+)/);
  return match ? parseInt(match[1], 10) : 25000;
}

/**
 * Evaluate Hard Feasibility Constraints (Rule 1: majority cannot override hard constraints).
 */
export function evaluateDestinationFeasibility(destination, members = []) {
  const estCost = parseEstimatedCostInr(destination);
  const reqDays = Number(destination.requiredDays || destination.durationDays || 4);
  const vegSupported = destination.vegFriendly !== false;
  const maxHikeKm = Number(destination.maxContinuousHikeKm || 4);

  const blockers = [];

  for (const m of members) {
    const hardLimit = toIntegerInr(m.hardLimit || m.flexBudget || POLICY_CONFIG.defaultIndividualCapInr);
    if (estCost > hardLimit) {
      blockers.push({
        memberId: m.id,
        memberName: m.name,
        constraint: 'HARD_BUDGET_LIMIT',
        detail: `Estimated cost ₹${estCost.toLocaleString()} exceeds ${m.name}'s hard limit of ₹${hardLimit.toLocaleString()}`
      });
    }

    if (!vegSupported && String(m.diet || '').toLowerCase().includes('veg')) {
      blockers.push({
        memberId: m.id,
        memberName: m.name,
        constraint: 'HARD_DIETARY_CONSTRAINT',
        detail: `Destination lacks verified vegetarian dining for ${m.name}`
      });
    }

    const memberConstraints = Array.isArray(m.hardConstraints) ? m.hardConstraints.join(' ').toLowerCase() : '';
    if (memberConstraints.includes('6km') && maxHikeKm > 6) {
      blockers.push({
        memberId: m.id,
        memberName: m.name,
        constraint: 'HARD_MOBILITY_CONSTRAINT',
        detail: `Route requires ${maxHikeKm}km hike exceeding ${m.name}'s 6km hard cap`
      });
    }

    if (m.maxDurationDays && reqDays > m.maxDurationDays) {
      blockers.push({
        memberId: m.id,
        memberName: m.name,
        constraint: 'HARD_DURATION_CONSTRAINT',
        detail: `Requires ${reqDays} days, exceeding ${m.name}'s ${m.maxDurationDays}-day availability`
      });
    }
  }

  // Group-level duration check when member calendars exist
  return {
    feasible: blockers.length === 0,
    blockers,
    estCostInr: estCost
  };
}

/**
 * Calculate dynamic factor scores (0-100) strictly from actual member inputs,
 * destination metadata, and availability calendars.
 */
export function computeDynamicDestinationScores({
  destinations = [],
  members = [],
  weights = POLICY_CONFIG.defaultScoringWeights,
  memberDateSelections = {},
  tripDurationDays = 4
}) {
  const safeMembers = members.length > 0 ? members : [];
  const totalWeight = Object.values(weights).reduce((acc, w) => acc + Number(w || 0), 0) || 1;

  // Compute common available days across members
  let commonDatesCount = null;
  const memberIdsWithDates = safeMembers.map(m => m.id).filter(id => (memberDateSelections[id] || []).length > 0);
  if (memberIdsWithDates.length > 0) {
    let common = [...memberDateSelections[memberIdsWithDates[0]]];
    for (let i = 1; i < memberIdsWithDates.length; i++) {
      const set = new Set(memberDateSelections[memberIdsWithDates[i]]);
      common = common.filter(d => set.has(d));
    }
    commonDatesCount = common.length;
  }

  const results = destinations.map(dest => {
    const feasibility = evaluateDestinationFeasibility(dest, safeMembers);
    const estCost = feasibility.estCostInr;

    // 1. Budget Fit (0-100): compares estCost against each member's preferred vs flex vs hard budget
    let budgetFit = 75;
    if (safeMembers.length > 0) {
      const perMemberBudgetScores = safeMembers.map(m => {
        const pref = toIntegerInr(m.prefBudget || 25000);
        const hard = toIntegerInr(m.hardLimit || m.flexBudget || 30000);
        if (estCost <= pref) return 100;
        if (estCost <= hard) {
          const ratio = (hard - estCost) / Math.max(1, hard - pref);
          return Math.round(55 + ratio * 45);
        }
        const overRatio = Math.min(1, (estCost - hard) / Math.max(1, hard));
        return Math.max(10, Math.round(45 - overRatio * 35));
      });
      budgetFit = Math.round(perMemberBudgetScores.reduce((a, b) => a + b, 0) / perMemberBudgetScores.length);
    }

    // 2. Preference Fit (0-100): matches member pace, diet, and interest tags against destination tags
    let prefFit = 70;
    if (safeMembers.length > 0) {
      const destTags = new Set([
        ...(dest.tags || []),
        ...(dest.matchReasons || []).join(' ').toLowerCase().split(/\W+/)
      ].map(t => String(t).toLowerCase()));

      const perMemberPrefScores = safeMembers.map(m => {
        let score = 60;
        const dietOk = dest.vegFriendly !== false || !String(m.diet || '').toLowerCase().includes('veg');
        if (dietOk) score += 15;
        const paceText = String(m.pace || m.pastRecords || '').toLowerCase();
        if (paceText.includes('relax') && (destTags.has('nature') || destTags.has('lake') || destTags.has('scenic') || destTags.has('moderate'))) score += 15;
        else if ((paceText.includes('adrenaline') || paceText.includes('trek') || paceText.includes('adventure')) && (destTags.has('trek') || destTags.has('adventure') || destTags.has('trekking') || destTags.has('waterfalls'))) score += 20;
        else if ((paceText.includes('photo') || paceText.includes('culture')) && (destTags.has('culture') || destTags.has('heritage') || destTags.has('nature'))) score += 15;
        else score += 10;

        if (m.hotelPref && dest.hasBoutiqueStays !== false) score += 10;
        return Math.min(100, score);
      });
      prefFit = Math.round(perMemberPrefScores.reduce((a, b) => a + b, 0) / perMemberPrefScores.length);
    }

    // 3. Date & Availability Fit (0-100): derived from actual memberDateSelections overlap vs requiredDays
    const reqDays = Number(dest.requiredDays || dest.durationDays || tripDurationDays || 4);
    let availability = 75;
    let availabilitySource = 'Synthetic default (no calendar dates entered)';
    if (commonDatesCount !== null) {
      availabilitySource = `Calculated from ${memberIdsWithDates.length} member calendars (${commonDatesCount} common days vs ${reqDays} needed)`;
      if (commonDatesCount >= reqDays) {
        availability = Math.min(100, 85 + (commonDatesCount - reqDays) * 5);
      } else if (commonDatesCount === 0) {
        availability = 20;
      } else {
        availability = Math.max(25, Math.round((commonDatesCount / reqDays) * 80));
      }
    }

    // 4. Travel Convenience (0-100): derived from transitHours / flight connectivity if present, else labelled synthetic
    const hasTransitMeta = typeof dest.transitHours === 'number';
    const convenience = hasTransitMeta
      ? Math.max(30, Math.min(100, Math.round(110 - dest.transitHours * 8)))
      : (dest.crowd === 'Low' ? 70 : dest.crowd === 'High' ? 88 : 84);

    // 5. Experience Value, Quality Trust, Flexibility (derived from destination attributes + synthetic catalog labels)
    const expValue = typeof dest.experienceIndex === 'number'
      ? dest.experienceIndex
      : Math.min(98, 72 + (dest.matchReasons?.length || 1) * 7);

    const qualityTrust = dest.vegFriendly !== false && dest.crowd !== 'Extreme Peak' ? 90 : 76;
    const flexibility = estCost <= 25000 ? 90 : estCost <= 32000 ? 84 : 62;

    const rawScores = {
      prefFit,
      budgetFit,
      expValue,
      convenience,
      qualityTrust,
      flexibility,
      availability
    };

    let weightedSum = 0;
    for (const [k, w] of Object.entries(weights)) {
      weightedSum += (rawScores[k] ?? 75) * Number(w || 0);
    }
    const computedScore = Math.round(weightedSum / totalWeight);

    const dynamicReasons = [
      `Budget fit ${budgetFit}/100 against ${safeMembers.length} member caps (est. ₹${estCost.toLocaleString()}/person)`,
      `Preference alignment ${prefFit}/100 across dietary & pace profiles`,
      `Availability score ${availability}/100 (${availabilitySource})`,
      !hasTransitMeta ? 'Convenience & quality indices use synthetic catalog metadata (labelled)' : `Direct transit ~${dest.transitHours}h`
    ];

    if (!feasibility.feasible) {
      dynamicReasons.unshift(`HARD CONSTRAINT BLOCKED: ${feasibility.blockers.map(b => b.detail).join('; ')}`);
    }

    return {
      ...dest,
      estCostInr: estCost,
      feasible: feasibility.feasible,
      hardBlockers: feasibility.blockers,
      currentScore: computedScore,
      rawScores,
      dynamicReasons,
      syntheticMetricsUsed: !hasTransitMeta || commonDatesCount === null
    };
  });

  // Sort strictly: Feasible options ranked first by score, infeasible options ranked below
  results.sort((a, b) => {
    if (a.feasible !== b.feasible) return a.feasible ? -1 : 1;
    return b.currentScore - a.currentScore;
  });

  return results;
}
