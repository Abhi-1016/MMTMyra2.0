// scripts/export-logs.js - Export sanitized LLM interaction & audit logs for academic appendix
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getAuditLogs, getInteractionLogs, redactSensitiveData } from '../backend/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const interactions = getInteractionLogs(1000);
const audits = getAuditLogs(1000);

const exportPayload = redactSensitiveData({
  exportedAt: new Date().toISOString(),
  product: 'Group Trip Orchestrator',
  interactionCount: interactions.length,
  auditCount: audits.length,
  interactions,
  audits
});

const outArg = process.argv[2];
if (outArg) {
  const outPath = path.resolve(rootDir, outArg);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(exportPayload, null, 2), 'utf8');
  console.log(`Exported ${interactions.length} interactions and ${audits.length} audit entries to ${outPath}`);
} else {
  console.log(JSON.stringify(exportPayload, null, 2));
}
