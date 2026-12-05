// js/agentic/schema.js - Minimal, dependency-free JSON Schema (draft-07 subset) validator used for structured LLM output.
// Supported keywords: type, required, properties, additionalProperties(false), items, enum, pattern, minimum, maximum,
// minLength, maxLength, maxItems.

export function validateSchema(value, schema, path = '$') {
  const errors = [];
  const t = schema.type;
  const actual = Array.isArray(value) ? 'array' : value === null ? 'null' : Number.isInteger(value) ? 'integer' : typeof value;
  const typeOk = !t || (Array.isArray(t) ? t : [t]).some(x => x === actual || (x === 'number' && actual === 'integer'));
  if (!typeOk) { errors.push(`${path}: expected ${t}, got ${actual}`); return errors; }
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${path}: value not in enum`);
  if (typeof value === 'string') {
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${path}: does not match ${schema.pattern}`);
    if (schema.minLength != null && value.length < schema.minLength) errors.push(`${path}: shorter than ${schema.minLength}`);
    if (schema.maxLength != null && value.length > schema.maxLength) errors.push(`${path}: longer than ${schema.maxLength}`);
  }
  if (typeof value === 'number') {
    if (schema.minimum != null && value < schema.minimum) errors.push(`${path}: below minimum ${schema.minimum}`);
    if (schema.maximum != null && value > schema.maximum) errors.push(`${path}: above maximum ${schema.maximum}`);
  }
  if (actual === 'object') {
    (schema.required || []).forEach(k => { if (!(k in value)) errors.push(`${path}.${k}: required`); });
    const props = schema.properties || {};
    for (const [k, v] of Object.entries(value)) {
      if (props[k]) errors.push(...validateSchema(v, props[k], `${path}.${k}`));
      else if (schema.additionalProperties === false) errors.push(`${path}.${k}: unexpected property`);
    }
  }
  if (actual === 'array') {
    if (schema.maxItems != null && value.length > schema.maxItems) errors.push(`${path}: more than ${schema.maxItems} items`);
    if (schema.items) value.forEach((v, i) => errors.push(...validateSchema(v, schema.items, `${path}[${i}]`)));
  }
  return errors;
}

export function parseJsonStrict(raw) {
  if (typeof raw !== 'string') return { ok: false, error: 'Output is not text' };
  let s = raw.trim();
  const fence = s.match(/^```(?:json)?\s*([\s\S]*?)```$/);
  if (fence) s = fence[1].trim();
  try { return { ok: true, value: JSON.parse(s) }; } catch (e) { return { ok: false, error: `Malformed JSON: ${e.message}` }; }
}

const ISO = '^\\d{4}-\\d{2}-\\d{2}$';

export const SCHEMAS = {
  dateSynthesis: {
    type: 'object', additionalProperties: false,
    required: ['proposedStartDate', 'proposedEndDate', 'tripDurationDays', 'recommendedFlightId', 'alternatives', 'conflicts', 'affectedTravellerIds', 'tradeOffs', 'justification', 'requiredApprovals'],
    properties: {
      proposedStartDate: { type: 'string', pattern: ISO }, proposedEndDate: { type: 'string', pattern: ISO },
      tripDurationDays: { type: 'integer', minimum: 1, maximum: 30 }, recommendedFlightId: { type: 'string', maxLength: 60 },
      alternatives: { type: 'array', maxItems: 4, items: { type: 'object', required: ['startDate', 'endDate', 'note'], properties: { startDate: { type: 'string' }, endDate: { type: 'string' }, note: { type: 'string', maxLength: 300 } } } },
      conflicts: { type: 'array', maxItems: 10, items: { type: 'object', required: ['travellerId', 'description'], properties: { travellerId: { type: 'string' }, description: { type: 'string', maxLength: 300 } } } },
      affectedTravellerIds: { type: 'array', maxItems: 10, items: { type: 'string' } },
      tradeOffs: { type: 'array', maxItems: 6, items: { type: 'string', maxLength: 300 } },
      justification: { type: 'string', minLength: 20, maxLength: 1200 },
      requiredApprovals: { type: 'array', maxItems: 5, items: { type: 'string', maxLength: 120 } }
    }
  },
  budgetEscalation: {
    type: 'object', additionalProperties: false,
    required: ['message', 'recommendedAlternativeIds', 'requiresHumanApproval'],
    properties: {
      message: { type: 'string', minLength: 20, maxLength: 900 },
      recommendedAlternativeIds: { type: 'array', maxItems: 4, items: { type: 'string', maxLength: 60 } },
      requiresHumanApproval: { type: 'boolean' }
    }
  },
  disruptionRecovery: {
    type: 'object', additionalProperties: false,
    required: ['recommendedOptionId', 'explanation', 'affectedTravellerIds'],
    properties: {
      recommendedOptionId: { type: 'string', maxLength: 60 },
      explanation: { type: 'string', minLength: 20, maxLength: 900 },
      affectedTravellerIds: { type: 'array', maxItems: 10, items: { type: 'string' } }
    }
  }
};
