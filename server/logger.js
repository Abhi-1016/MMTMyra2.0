// server/logger.js - Append-only JSONL logging with secret and PII redaction.
import fs from 'fs';
import path from 'path';

const PATTERNS = [
  [/AIza[0-9A-Za-z_\-]{20,}/g, '[REDACTED_API_KEY]'],
  [/AQ\.[0-9A-Za-z_\-]{20,}/g, '[REDACTED_API_KEY]'],
  [/sk-[0-9A-Za-z_\-]{16,}/g, '[REDACTED_API_KEY]'],
  [/(bearer\s+)[0-9A-Za-z._\-]+/gi, '$1[REDACTED]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]'],
  [/[a-z0-9._-]+@ok[a-z]+/gi, '[REDACTED_UPI]'],
  [/\+?91[\s-]?\d{5}[\s-]?\d{5}/g, '[REDACTED_PHONE]']
];
const SECRET_KEYS = /^(api[_-]?key|authorization|x-goog-api-key|password|secret|token|llm_api_key)$/i;

export function redact(value) {
  if (typeof value === 'string') return PATTERNS.reduce((s, [re, rep]) => s.replace(re, rep), value);
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET_KEYS.test(k) ? '[REDACTED]' : redact(v)]));
  }
  return value;
}

export function createJsonlLogger(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  return (entry) => {
    const line = JSON.stringify(redact({ ts: new Date().toISOString(), ...entry }));
    fs.appendFileSync(file, line + '\n');
  };
}
