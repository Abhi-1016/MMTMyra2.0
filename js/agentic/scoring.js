// js/agentic/scoring.js - Consensus Agent dynamic destination scoring.
// Hard feasibility is evaluated first and can never be outvoted; soft factors are normalised to 0..1, weighted
// (POLICY.scoringWeights) and re-normalised when a factor is missing. Synthetic factors are flagged as such.

import { POLICY } from './policy.js';
import { feasibleWindows } from './rule-engine.js';

// Illustrative travel convenience from the group's origin (DEL). SYNTHETIC: not derived from traveller input.
const SYNTHETIC_CONVENIENCE = { meghalaya: 0.6, goa: 0.9, kashmir: 0.7, kerala: 0.7 };

const clamp01 = x => Math.max(0, Math.min(1, x));

export function scoreDestinations({ destinations, travellers, votes = {}, calendarDates = [] }) {
  const W = POLICY.scoringWeights;
  const windows = feasibleWindows(travellers, calendarDates, POLICY.minTripDays, POLICY.maxTripDays);
  const longest = windows.reduce((m, w) => Math.max(m, w.days), 0);
  const voteCount = Object.values(votes).filter(Boolean).length;
  return destinations.map(d => {
    const blockers = travellers.filter(t => t.spendingCapPaise < d.budgetMinPaise);
    const hardFeasible = blockers.length === 0;
    const factors = {
      dateCompatibility: { value: travellers.length ? longest / POLICY.maxTripDays : null, synthetic: false, note: `Longest all-available window: ${longest} day(s); single synthetic calendar shared by all destinations` },
      budgetCompatibility: {
        value: travellers.length ? travellers.reduce((s, t) => s + clamp01((t.preferredBudgetPaise - d.budgetMinPaise) / Math.max(1, d.budgetMaxPaise - d.budgetMinPaise)), 0) / travellers.length : null,
        synthetic: false, note: 'Mean of each traveller\'s preferred budget position within the package price band'
      },
      preferenceAlignment: {
        value: travellers.some(t => t.interests?.length) ? travellers.reduce((s, t) => s + (t.interests?.length ? t.interests.filter(i => d.tags.includes(i)).length / t.interests.length : 0), 0) / travellers.length : null,
        synthetic: false, note: 'Share of each traveller\'s stated interests matched by destination tags'
      },
      voteAlignment: { value: voteCount ? Object.values(votes).filter(v => v === d.id).length / travellers.length : null, synthetic: false, note: voteCount ? `${Object.values(votes).filter(v => v === d.id).length} of ${travellers.length} votes` : 'No votes yet (factor excluded)' },
      travelConvenience: { value: SYNTHETIC_CONVENIENCE[d.id] ?? null, synthetic: true, note: 'Illustrative synthetic factor (not computed from inputs)' }
    };
    let wsum = 0, score = 0;
    for (const [k, f] of Object.entries(factors)) { if (f.value == null) continue; wsum += W[k]; score += W[k] * f.value; }
    const total = wsum ? Math.round((score / wsum) * 1000) / 10 : 0;
    return {
      destinationId: d.id, name: d.name, hardFeasible, score: hardFeasible ? total : 0, rawSoftScore: total, factors,
      infeasibleReason: hardFeasible ? null : `Package minimum ₹${(d.budgetMinPaise / 100).toLocaleString('en-IN')} exceeds the hard cap of ${blockers.map(b => b.name).join(', ')}`
    };
  }).sort((a, b) => (b.hardFeasible - a.hardFeasible) || (b.score - a.score));
}

export function tallyVotes(scored, votes) {
  const counts = {};
  Object.values(votes).forEach(v => { counts[v] = (counts[v] || 0) + 1; });
  const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const majority = ranked[0]?.[0] || null;
  const feasible = scored.filter(s => s.hardFeasible);
  const feasibleRanked = ranked.filter(([id]) => feasible.some(s => s.destinationId === id));
  const winner = feasibleRanked[0]?.[0] || feasible[0]?.destinationId || null;
  return { counts, majority, winner, majorityOverridden: !!majority && majority !== winner && !feasible.some(s => s.destinationId === majority) };
}
