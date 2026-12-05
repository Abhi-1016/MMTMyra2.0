// scripts/run-all-tests.js - Run all automated unit, integration & governance test suites
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const scratchDir = path.join(rootDir, 'scratch');

const testFiles = fs.readdirSync(scratchDir)
  .filter(f => f.startsWith('test-') && (f.endsWith('.js') || f.endsWith('.mjs')))
  .sort();

let passedSuites = 0;
let failedSuites = 0;

for (const file of testFiles) {
  const fullPath = path.join(scratchDir, file);
  console.log(`\n>>> Running ${file}...`);
  const res = spawnSync(process.execPath, [fullPath], { cwd: rootDir, stdio: 'inherit' });
  if (res.status === 0) {
    passedSuites += 1;
  } else {
    failedSuites += 1;
    console.error(`<<< FAILED: ${file} (exit ${res.status})`);
  }
}

console.log(`\n================================================`);
console.log(`TOTAL TEST SUITES: ${passedSuites + failedSuites} | PASSED: ${passedSuites} | FAILED: ${failedSuites}`);
console.log(`================================================\n`);
if (failedSuites > 0) process.exit(1);
