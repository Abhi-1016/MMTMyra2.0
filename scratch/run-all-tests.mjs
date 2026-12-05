// Runs every offline test suite (legacy UI/state suites + governance + backend HTTP).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const files = fs.readdirSync(dir).filter(f => /^test-.*\.(m?js)$/.test(f) && f !== 'test-agentic-live-llm.mjs').sort();
const rows = [];
for (const f of files) {
  const t = Date.now();
  const r = spawnSync(process.execPath, [path.join(dir, f)], { encoding: 'utf8', timeout: 120000 });
  const ok = r.status === 0;
  rows.push({ f, ok, ms: Date.now() - t });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${f}  (${Date.now() - t} ms)`);
  if (!ok) console.log((r.stdout + r.stderr).split('\n').filter(l => /✗|FAIL|Error/.test(l)).slice(0, 5).join('\n'));
}
const failed = rows.filter(r => !r.ok).length;
console.log(`\n${rows.length - failed}/${rows.length} suites passed`);
process.exit(failed ? 1 : 0);
