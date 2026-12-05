// backend/llm-provider.js - Configurable Multi-Provider LLM Adapter (Gemini, OpenAI, Anthropic)
import { getLlmConfig } from './env.js';

export function extractJsonFromText(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('Empty LLM text output');
  }
  const trimmed = rawText.trim();
  // Try direct parse first
  try {
    return JSON.parse(trimmed);
  } catch {
    // Strip markdown fences if present
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch && fenceMatch[1]) {
      return JSON.parse(fenceMatch[1].trim());
    }
    // Extract outermost JSON object
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Malformed JSON in LLM output');
  }
}

async function callGemini({ apiKey, model, systemPrompt, userPrompt, timeoutMs, maxTokens, fetchImpl }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: maxTokens,
          responseMimeType: 'application/json'
        }
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `Gemini HTTP ${res.status}`;
      const err = new Error(msg);
      err.statusCode = res.status;
      err.isRateLimit = res.status === 429;
      throw err;
    }
    const rawText = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
    const usage = data?.usageMetadata ? {
      promptTokens: data.usageMetadata.promptTokenCount ?? null,
      completionTokens: data.usageMetadata.candidatesTokenCount ?? null,
      totalTokens: data.usageMetadata.totalTokenCount ?? null
    } : null;
    return { rawText, usage, modelVersion: data.modelVersion || model };
  } catch (err) {
    if (err.name === 'AbortError') {
      const tErr = new Error(`Gemini request timed out after ${timeoutMs}ms`);
      tErr.isTimeout = true;
      throw tErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function callOpenAI({ apiKey, model, systemPrompt, userPrompt, timeoutMs, maxTokens, fetchImpl }) {
  const endpoint = 'https://api.openai.com/v1/chat/completions';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ]
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data?.error?.message || `OpenAI HTTP ${res.status}`);
      err.statusCode = res.status;
      err.isRateLimit = res.status === 429;
      throw err;
    }
    const rawText = data?.choices?.[0]?.message?.content || '';
    const usage = data?.usage ? {
      promptTokens: data.usage.prompt_tokens ?? null,
      completionTokens: data.usage.completion_tokens ?? null,
      totalTokens: data.usage.total_tokens ?? null
    } : null;
    return { rawText, usage, modelVersion: data.model || model };
  } catch (err) {
    if (err.name === 'AbortError') {
      const tErr = new Error(`OpenAI request timed out after ${timeoutMs}ms`);
      tErr.isTimeout = true;
      throw tErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function callAnthropic({ apiKey, model, systemPrompt, userPrompt, timeoutMs, maxTokens, fetchImpl }) {
  const endpoint = 'https://api.anthropic.com/v1/messages';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature: 0.2,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }]
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data?.error?.message || `Anthropic HTTP ${res.status}`);
      err.statusCode = res.status;
      err.isRateLimit = res.status === 429;
      throw err;
    }
    const rawText = (data?.content || []).map(c => c.text || '').join('');
    const usage = data?.usage ? {
      promptTokens: data.usage.input_tokens ?? null,
      completionTokens: data.usage.output_tokens ?? null,
      totalTokens: ((data.usage.input_tokens || 0) + (data.usage.output_tokens || 0)) || null
    } : null;
    return { rawText, usage, modelVersion: data.model || model };
  } catch (err) {
    if (err.name === 'AbortError') {
      const tErr = new Error(`Anthropic request timed out after ${timeoutMs}ms`);
      tErr.isTimeout = true;
      throw tErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

const ADAPTERS = {
  gemini: callGemini,
  openai: callOpenAI,
  anthropic: callAnthropic
};

export async function invokeLlm({ systemPrompt, userPrompt, overrideConfig = null, fetchImpl = fetch }) {
  const cfg = { ...getLlmConfig(), ...(overrideConfig || {}) };
  if (!cfg.configured || !cfg.apiKey) {
    const err = new Error('LLM_API_KEY not configured on server; live inference unavailable.');
    err.code = 'NO_API_KEY';
    throw err;
  }
  const adapter = ADAPTERS[cfg.provider];
  if (!adapter) {
    const err = new Error(`Unsupported LLM_PROVIDER: ${cfg.provider}`);
    err.code = 'UNSUPPORTED_PROVIDER';
    throw err;
  }

  let result;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      result = await adapter({
        apiKey: cfg.apiKey,
        model: cfg.model,
        systemPrompt,
        userPrompt,
        timeoutMs: cfg.timeoutMs,
        maxTokens: cfg.maxTokens,
        fetchImpl
      });
      break;
    } catch (err) {
      const isTransient = err.statusCode === 502 || err.statusCode === 503 || err.statusCode === 504;
      if (attempt < 2 && isTransient) {
        await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }

  const parsedJson = extractJsonFromText(result.rawText);
  return {
    provider: cfg.provider,
    model: result.modelVersion || cfg.model,
    rawText: result.rawText,
    parsedJson,
    usage: result.usage
  };
}
