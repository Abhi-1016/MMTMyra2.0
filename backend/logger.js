// backend/logger.js - Redacted Append-Only JSONL Interaction & Audit Logging
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const logsDir = path.join(rootDir, 'logs');

const INTERACTION_LOG_PATH = path.join(logsDir, 'agent-interactions.jsonl');
const AUDIT_LOG_PATH = path.join(logsDir, 'audit-log.jsonl');

function ensureLogsDir() {
  if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir, { recursive: true });
  }
}

/**
 * Redact API keys, bearer tokens, phones, and UPI IDs before persisting logs.
 */
export function redactSensitiveData(value) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value
      .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_API_KEY]')
      .replace(/AQ\.[0-9A-Za-z\-_]{20,}/g, '[REDACTED_API_KEY]')
      .replace(/sk-[0-9A-Za-z\-_]{16,}/g, '[REDACTED_API_KEY]')
      .replace(/Bearer\s+[0-9A-Za-z\-._~+/]+=*/gi, 'Bearer [REDACTED]')
      .replace(/(\+91[\s-]?)?[6-9]\d{9}/g, '[REDACTED_PHONE]')
      .replace(/[a-zA-Z0-9._-]+@(okhdfcbank|okaxis|icici|paytm|ybl|oksbi|upi)/gi, '[REDACTED_UPI]');
  }
  if (Array.isArray(value)) {
    return value.map(item => redactSensitiveData(item));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const lower = k.toLowerCase();
      if (lower.includes('apikey') || lower.includes('api_key') || lower.includes('authorization') || lower === 'token' || lower === 'secret' || lower === 'upiid' || lower === 'phone') {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitiveData(v);
      }
    }
    return out;
  }
  return value;
}

export function appendInteractionLog(entry) {
  ensureLogsDir();
  const record = redactSensitiveData({
    timestamp: new Date().toISOString(),
    ...entry
  });
  fs.appendFileSync(INTERACTION_LOG_PATH, JSON.stringify(record) + '\n', 'utf8');
  return record;
}

export function appendAuditLog(entry) {
  ensureLogsDir();
  const record = redactSensitiveData({
    id: entry.id || `audit-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    timestamp: new Date().toISOString(),
    ...entry
  });
  fs.appendFileSync(AUDIT_LOG_PATH, JSON.stringify(record) + '\n', 'utf8');
  return record;
}

export function readJsonlFile(filePath, limit = 200) {
  if (!fs.existsSync(filePath)) return [];
  const lines = fs.readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean);
  const slice = lines.slice(-limit);
  return slice.map(line => {
    try {
      return JSON.parse(line);
    } catch {
      return null;
    }
  }).filter(Boolean);
}

export function getInteractionLogs(limit = 200) {
  return readJsonlFile(INTERACTION_LOG_PATH, limit);
}

export function getAuditLogs(limit = 300) {
  return readJsonlFile(AUDIT_LOG_PATH, limit);
}

export { INTERACTION_LOG_PATH, AUDIT_LOG_PATH, logsDir };
