// scratch/server.js - Zero-dependency HTTP server for the Group Trip Orchestrator.
// Serves the static app and the governed agent API (POST /agent, /api/*). Live LLM inference is enabled when
// LLM_API_KEY is set in the environment or a local .env file (never committed); otherwise the API runs in
// clearly labelled Simulation Mode.
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadEnv } from '../server/env.js';
import { createApp } from '../server/app.js';
import { createProviderFromEnv } from '../server/llm-provider.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadEnv(path.join(rootDir, '.env'));

const PORT = Number(process.env.PORT) || 8080;
let llm = null;
try { llm = createProviderFromEnv(process.env); } catch (err) { console.error(`⚠️  LLM provider not started: ${err.message}`); }
const app = createApp({ rootDir, llm, llmInfo: { provider: process.env.LLM_PROVIDER || 'gemini', model: process.env.LLM_MODEL || 'gemini-3.5-flash-lite' } });

http.createServer((req, res) => { app.handle(req, res); }).listen(PORT, '0.0.0.0', () => {
  console.log('🚀 Group Trip Orchestrator server running at:');
  console.log(`   Local:   http://localhost:${PORT}/index.html`);
  console.log(`   Mode:    ${llm ? `LIVE LLM (${process.env.LLM_PROVIDER || 'gemini'} / ${process.env.LLM_MODEL || 'gemini-3.5-flash-lite'})` : 'Simulation Mode — Live LLM inference unavailable'}`);
});
