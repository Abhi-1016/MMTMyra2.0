// server/llm-provider.js - Server-side LLM provider abstraction (Gemini, OpenAI, Anthropic).
// API keys never leave the server. A labelled FIXTURE provider exists for automated tests only.

function makeTimeoutAbort(timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  return { signal: ctrl.signal, clear: () => clearTimeout(timer) };
}

export function createGeminiProvider({ apiKey, model = 'gemini-3.5-flash-lite', timeoutMs = 25000, fetchImpl = globalThis.fetch }) {
  if (!apiKey) throw new Error('LLM_API_KEY missing');
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  return async ({ system, user }) => {
    const t = makeTimeoutAbort(timeoutMs);
    const base = { provider: 'gemini', model };
    try {
      const res = await fetchImpl(endpoint, {
        method: 'POST', signal: t.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.4, maxOutputTokens: 2048 }
        })
      });
      if (res.status === 429) return { ...base, ok: false, errorType: 'rate-limit', error: 'Provider rate limit (HTTP 429)' };
      if (!res.ok) return { ...base, ok: false, errorType: 'provider-error', error: `Provider HTTP ${res.status}` };
      const body = await res.json();
      const text = body?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
      if (!text) return { ...base, ok: false, errorType: 'empty-output', error: `Empty output (${body?.candidates?.[0]?.finishReason || body?.promptFeedback?.blockReason || 'unknown'})` };
      const u = body.usageMetadata || {};
      return { ...base, ok: true, text, usage: { promptTokens: u.promptTokenCount ?? null, outputTokens: u.candidatesTokenCount ?? null, totalTokens: u.totalTokenCount ?? null } };
    } catch (err) {
      if (err.name === 'AbortError') return { ...base, ok: false, errorType: 'timeout', error: `Provider timeout after ${timeoutMs} ms` };
      return { ...base, ok: false, errorType: 'network-error', error: String(err.message || err) };
    } finally { t.clear(); }
  };
}

export function createOpenAIProvider({ apiKey, model = 'gpt-4o-mini', timeoutMs = 25000, fetchImpl = globalThis.fetch }) {
  if (!apiKey) throw new Error('LLM_API_KEY missing');
  return async ({ system, user }) => {
    const t = makeTimeoutAbort(timeoutMs);
    const base = { provider: 'openai', model };
    try {
      const res = await fetchImpl('https://api.openai.com/v1/chat/completions', {
        method: 'POST', signal: t.signal,
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        body: JSON.stringify({
          model, temperature: 0.3, max_tokens: 2048,
          response_format: { type: 'json_object' },
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }]
        })
      });
      if (res.status === 429) return { ...base, ok: false, errorType: 'rate-limit', error: 'Provider rate limit (HTTP 429)' };
      if (!res.ok) return { ...base, ok: false, errorType: 'provider-error', error: `Provider HTTP ${res.status}` };
      const body = await res.json();
      const text = body?.choices?.[0]?.message?.content || '';
      if (!text) return { ...base, ok: false, errorType: 'empty-output', error: 'Empty output from OpenAI' };
      const u = body.usage || {};
      return { ...base, ok: true, text, usage: { promptTokens: u.prompt_tokens ?? null, outputTokens: u.completion_tokens ?? null, totalTokens: u.total_tokens ?? null } };
    } catch (err) {
      if (err.name === 'AbortError') return { ...base, ok: false, errorType: 'timeout', error: `Provider timeout after ${timeoutMs} ms` };
      return { ...base, ok: false, errorType: 'network-error', error: String(err.message || err) };
    } finally { t.clear(); }
  };
}

export function createAnthropicProvider({ apiKey, model = 'claude-3-5-sonnet-latest', timeoutMs = 25000, fetchImpl = globalThis.fetch }) {
  if (!apiKey) throw new Error('LLM_API_KEY missing');
  return async ({ system, user }) => {
    const t = makeTimeoutAbort(timeoutMs);
    const base = { provider: 'anthropic', model };
    try {
      const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
        method: 'POST', signal: t.signal,
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: 2048, temperature: 0.3, system, messages: [{ role: 'user', content: user }] })
      });
      if (res.status === 429) return { ...base, ok: false, errorType: 'rate-limit', error: 'Provider rate limit (HTTP 429)' };
      if (!res.ok) return { ...base, ok: false, errorType: 'provider-error', error: `Provider HTTP ${res.status}` };
      const body = await res.json();
      const text = body?.content?.map(c => c.text || '').join('') || '';
      if (!text) return { ...base, ok: false, errorType: 'empty-output', error: 'Empty output from Anthropic' };
      const u = body.usage || {};
      return { ...base, ok: true, text, usage: { promptTokens: u.input_tokens ?? null, outputTokens: u.output_tokens ?? null, totalTokens: (u.input_tokens || 0) + (u.output_tokens || 0) } };
    } catch (err) {
      if (err.name === 'AbortError') return { ...base, ok: false, errorType: 'timeout', error: `Provider timeout after ${timeoutMs} ms` };
      return { ...base, ok: false, errorType: 'network-error', error: String(err.message || err) };
    } finally { t.clear(); }
  };
}

// TEST FIXTURE ONLY - returns pre-written responses. Never used by the running app; outputs are tagged provider "fixture".
export function createFixtureProvider(responder) {
  return async (req) => {
    const r = await responder(req);
    if (r && r.ok === false) return { provider: 'fixture', model: 'mock', ...r };
    return { provider: 'fixture', model: 'mock', ok: true, text: typeof r === 'string' ? r : JSON.stringify(r), usage: null };
  };
}

export function createProviderFromEnv(env = process.env) {
  const provider = (env.LLM_PROVIDER || 'gemini').toLowerCase();
  if (!env.LLM_API_KEY || env.LLM_DISABLED === 'true') return null;
  const timeoutMs = Number(env.LLM_TIMEOUT_MS) || 25000;
  if (provider === 'gemini') return createGeminiProvider({ apiKey: env.LLM_API_KEY, model: env.LLM_MODEL || 'gemini-3.5-flash-lite', timeoutMs });
  if (provider === 'openai') return createOpenAIProvider({ apiKey: env.LLM_API_KEY, model: env.LLM_MODEL || 'gpt-4o-mini', timeoutMs });
  if (provider === 'anthropic') return createAnthropicProvider({ apiKey: env.LLM_API_KEY, model: env.LLM_MODEL || 'claude-3-5-sonnet-latest', timeoutMs });
  throw new Error(`Unsupported LLM_PROVIDER "${provider}" (implemented: gemini, openai, anthropic)`);
}
