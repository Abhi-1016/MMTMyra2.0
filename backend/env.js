// backend/env.js - Server-side environment loader and validation (zero secret exposure)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

let loaded = false;

export function loadEnvFile(customPath = null) {
  if (loaded && !customPath) return;
  const envPath = customPath || path.join(rootDir, '.env');
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
  loaded = true;
}

export function getLlmConfig() {
  loadEnvFile();
  const provider = (process.env.LLM_PROVIDER || 'gemini').toLowerCase().trim();
  const apiKey = (process.env.LLM_API_KEY || '').trim();
  const defaultModels = {
    gemini: 'gemini-3.5-flash-lite',
    openai: 'gpt-4o-mini',
    anthropic: 'claude-3-5-haiku-latest'
  };
  const model = (process.env.LLM_MODEL || defaultModels[provider] || 'gemini-3.5-flash-lite').trim();
  const timeoutMs = Math.max(2000, Math.min(60000, parseInt(process.env.LLM_TIMEOUT_MS || '20000', 10) || 20000));
  const maxTokens = Math.max(256, Math.min(4096, parseInt(process.env.LLM_MAX_TOKENS || '1500', 10) || 1500));

  const isPlaceholder = !apiKey || apiKey === 'your_llm_api_key_here' || apiKey.startsWith('replace_');
  const supportedProviders = ['gemini', 'openai', 'anthropic'];
  const providerValid = supportedProviders.includes(provider);

  return {
    provider,
    apiKey: isPlaceholder ? '' : apiKey,
    model,
    timeoutMs,
    maxTokens,
    configured: !isPlaceholder && providerValid,
    providerValid
  };
}

export function getPublicLlmStatus() {
  const cfg = getLlmConfig();
  return {
    provider: cfg.provider,
    model: cfg.model,
    liveInferenceAvailable: cfg.configured,
    mode: cfg.configured ? 'live' : 'simulation'
  };
}
