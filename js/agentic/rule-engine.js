// js/agentic/rule-engine.js - Deterministic policy-validation layer.
// "LLM proposes. Rules verify. Humans approve. System executes."
// Every function here is pure and deterministic; no LLM output is trusted without passing these checks.

import { POLICY } from './policy.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseTime12h(str) {
  if (!str) return null;
  const m = String(str).match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!m) return null;
  let h = parseInt(m[1], 10) % 12;
  if (m[3].toUpperCase() === 'PM') h += 12;
  return h * 60 + parseInt(m[2], 10);
}

export function daysBetweenInclusive(startIso, endIso) {
  const s = Date.parse(`${startIso}T00:00:00Z`);
  const e = Date.parse(`${endIso}T00:00:00Z`);
  if (Number.isNaN(s) || Number.isNaN(e)) return null;
  return Math.round((e - s) / 86400000) + 1;
}

export function enumerateDates(startIso, endIso) {
  const out = [];
  const n = daysBetweenInclusive(startIso, endIso);
  if (!n || n < 1 || n > 60) return out;
  const s = Date.parse(`${startIso}T00:00:00Z`);
  for (let i = 0; i < n; i++) out.push(new Date(s + i * 86400000).toISOString().slice(0, 10));
  return out;
}

// Rule 1 helper: hard constraint check for a flight option against every traveller's day-1 departure constraint.
export function flightHardConstraintViolations(flight, travellers) {
  const dep = parseTime12h(flight?.outboundTimes);
  const violations = [];
  for (const t of travellers) {
    const earliest = t.hardConstraints?.earliestDay1DepartureMinutes;
    if (earliest != null && dep != null && dep < earliest) {
      violations.push({
        travellerId: t.id,
        travellerName: t.name,
        rule: 'HARD_DEPARTURE_TIME',
        detail: `${flight.airline} departs ${flight.outboundTimes.split('➔')[0].trim()}, before ${t.name}'s hard constraint (no departure before ${minutesToLabel(earliest)}).`
      });
    }
  }
  return violations;
}

export function minutesToLabel(mins) {
  const h = Math.floor(mins / 60), m = mins % 60;
  const ap = h >= 12 ? 'PM' : 'AM';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, '0')} ${ap}`;
}

// Workflow A: validate a (possibly LLM-generated) date proposal against hard facts.
export function validateDateProposal(p, ctx) {
  const errors = [];
  const warnings = [];
  if (!p || typeof p !== 'object') return { valid: false, errors: ['Proposal is not an object'], warnings };
  const { proposedStartDate: s, proposedEndDate: e } = p;
  if (!ISO_DATE.test(s || '') || !ISO_DATE.test(e || '')) {
    errors.push('Start/end dates must be ISO YYYY-MM-DD');
    return { valid: false, errors, warnings };
  }
  const n = daysBetweenInclusive(s, e);
  if (n == null || n < 1) errors.push(`End date ${e} is before start date ${s}`);
  else {
    if (n < ctx.minDays || n > ctx.maxDays) errors.push(`Trip duration ${n} days is outside policy bounds (${ctx.minDays}-${ctx.maxDays})`);
    if (p.tripDurationDays != null && Number(p.tripDurationDays) !== n) errors.push(`Stated duration ${p.tripDurationDays} contradicts dates (${n} days)`);
  }
  const days = enumerateDates(s, e);
  if (ctx.calendarDates && days.some(d => !ctx.calendarDates.includes(d))) errors.push('Proposed dates fall outside the confirmed planning calendar');
  for (const t of ctx.travellers) {
    const avail = new Set(t.availableDates || []);
    const missing = days.filter(d => !avail.has(d));
    if (missing.length) errors.push(`${t.name} (${t.id}) is not available on ${missing.join(', ')} (hard availability constraint)`);
  }
  if (p.recommendedFlightId != null && p.recommendedFlightId !== '') {
    const fl = (ctx.flights || []).find(f => f.id === p.recommendedFlightId);
    if (!fl) errors.push(`Flight reference "${p.recommendedFlightId}" does not exist in the supplied inventory (hallucinated reference)`);
    else flightHardConstraintViolations(fl, ctx.travellers).forEach(v => errors.push(v.detail));
  }
  const ids = new Set(ctx.travellers.map(t => t.id));
  (p.affectedTravellerIds || []).forEach(id => { if (!ids.has(id)) errors.push(`Unknown traveller id "${id}" referenced`); });
  (p.alternatives || []).forEach((a, i) => {
    if (!ISO_DATE.test(a.startDate || '') || !ISO_DATE.test(a.endDate || '')) warnings.push(`Alternative ${i + 1} has malformed dates and was discarded`);
  });
  return { valid: errors.length === 0, errors, warnings };
}

// Deterministic feasibility: all contiguous windows where every traveller is available.
export function feasibleWindows(travellers, calendarDates, minDays, maxDays) {
  const sorted = [...calendarDates].sort();
  const ok = d => travellers.every(t => (t.availableDates || []).includes(d));
  const wins = [];
  for (let i = 0; i < sorted.length; i++) {
    for (let len = maxDays; len >= minDays; len--) {
      const s = sorted[i];
      const range = enumerateDates(s, new Date(Date.parse(`${s}T00:00:00Z`) + (len - 1) * 86400000).toISOString().slice(0, 10));
      if (range.length === len && range.every(d => sorted.includes(d) && ok(d))) { wins.push({ startDate: range[0], endDate: range[len - 1], days: len }); break; }
    }
  }
  return wins;
}

// Rule 3: individual spending caps (integer paise).
export function capBreaches(shares, travellers) {
  const out = [];
  for (const t of travellers) {
    const share = shares[t.id];
    if (!share) continue;
    const capPaise = t.spendingCapPaise;
    if (share.totalPaise > capPaise) {
      out.push({ travellerId: t.id, travellerName: t.name, capPaise, projectedPaise: share.totalPaise, excessPaise: share.totalPaise - capPaise });
    }
  }
  return out;
}

export function groupBudgetCheck(shares, travellers) {
  const totalPaise = Object.values(shares).reduce((s, x) => s + x.totalPaise, 0);
  const groupBudgetPaise = travellers.length * POLICY.groupBudgetPerPersonInr * 100;
  return { totalPaise, groupBudgetPaise, withinGroupBudget: totalPaise <= groupBudgetPaise };
}

// Rule 4
export function requiresOperationsApproval(amountPaise) {
  return Math.abs(amountPaise) > POLICY.financialApprovalThresholdInr * 100;
}

// Rule 5
export function bookingDependencyErrors(type, bookings) {
  const deps = POLICY.bookingDependencies[type] || [];
  return deps.filter(d => !['booked', 'skipped'].includes(bookings[d]?.status))
    .map(d => `Booking dependency violated: "${type}" requires "${d}" to be booked (or explicitly skipped) first`);
}

// Workflow B: semantic validation of an LLM-generated escalation.
export function validateEscalationOutput(out, allowed) {
  const errors = [];
  if (!out || typeof out.message !== 'string' || out.message.trim().length < 20) errors.push('Escalation message missing or too short');
  const ids = new Set(allowed.alternativeIds);
  (out?.recommendedAlternativeIds || []).forEach(id => { if (!ids.has(id)) errors.push(`Unknown alternative id "${id}" (hallucinated option)`); });
  const msg = out?.message || '';
  const amounts = [...msg.matchAll(/(?:₹|INR\s?|Rs\.?\s?)\s?([\d,]+)/gi)].map(m => parseInt(m[1].replace(/,/g, ''), 10));
  const allowedSet = new Set(allowed.amountsInr);
  amounts.forEach(a => { if (!allowedSet.has(a)) errors.push(`Message cites ₹${a}, which is not a deterministically computed figure`); });
  if (/\b(has been|have been|is now|was)\s+(approved|increased|raised|authori[sz]ed|charged|debited)\b/i.test(msg)) {
    errors.push('Message claims an approval or limit change that only a human can make');
  }
  if (out?.requiresHumanApproval === false) errors.push('Escalation must require human approval');
  return { valid: errors.length === 0, errors };
}

export function validateRecoveryOutput(out, allowedOptionIds) {
  const errors = [];
  if (!out || !allowedOptionIds.includes(out.recommendedOptionId)) errors.push(`Recommended option "${out?.recommendedOptionId}" is not one of the supplied options`);
  if (!out || typeof out.explanation !== 'string' || out.explanation.length < 20) errors.push('Recovery explanation missing');
  return { valid: errors.length === 0, errors };
}
