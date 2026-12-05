// js/agentic/money.js - Integer-paise money helpers. Critical currency validation never uses floats.

export function toPaise(inr) {
  const n = Number(inr);
  if (!Number.isFinite(n)) throw new Error(`Invalid amount: ${inr}`);
  const p = Math.round(n * 100);
  if (!Number.isSafeInteger(p)) throw new Error(`Amount out of range: ${inr}`);
  return p;
}

export function fromPaise(paise) {
  return Math.round(paise) / 100;
}

export function addPaise(...vals) {
  return vals.reduce((s, v) => {
    if (!Number.isSafeInteger(v)) throw new Error(`Non-integer paise value: ${v}`);
    return s + v;
  }, 0);
}

export function formatInr(paise) {
  const rupees = Math.round(paise / 100);
  return `₹${rupees.toLocaleString('en-IN')}`;
}
