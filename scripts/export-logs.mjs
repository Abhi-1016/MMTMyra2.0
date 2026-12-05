// Exports redacted runtime logs and the persisted audit trail into exports/<timestamp>/ for submission evidence.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redact } from '../server/logger.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'exports', new Date().toISOString().replace(/[:.]/g, '-'));
fs.mkdirSync(out, { recursive: true });
let n = 0;
for (const f of ['audit.jsonl', 'agent-interactions.jsonl']) {
  const src = path.join(root, 'logs', f);
  if (!fs.existsSync(src)) continue;
  const lines = fs.readFileSync(src, 'utf8').split('\n').filter(Boolean).map(l => JSON.stringify(redact(JSON.parse(l))));
  fs.writeFileSync(path.join(out, f), lines.join('\n') + '\n'); n++;
}
const statePath = path.join(root, 'data', 'runtime', 'state.json');
if (fs.existsSync(statePath)) {
  const s = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  fs.writeFileSync(path.join(out, 'audit-trail.json'), JSON.stringify(redact(s.audit), null, 2));
  fs.writeFileSync(path.join(out, 'agent-trace.json'), JSON.stringify(redact(s.trace), null, 2)); n += 2;
}
console.log(n ? `Exported ${n} files to ${path.relative(root, out)}` : 'No runtime logs found — run the server and a demo first.');
