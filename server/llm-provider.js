// server/llm-provider.js - Server-side LLM provider abstraction. API keys never leave the server.
// Implemented adapter: Google Gemini (generateContent, JSON mode). A labelled FIXTURE provider exists for tests only.

export function createGeminiProvider({ apiKey, model, timeoutMs = 25000, fetchImpl = globalThis.fetch }) {
  if (!apiKey) throw new Error('LLM_API_KEY missing');
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  return async ({ system, user }) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const base = { provider: 'gemini', model };
    try {
      const res = await fetchImpl(endpoint, {
        method: 'POST', signal: ctrl.signal,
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
    } finally { clearTimeout(timer); }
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
  if (provider === 'gemini') return createGeminiProvider({ apiKey: env.LLM_API_KEY, model: env.LLM_MODEL || 'gemini-3.5-flash-lite', timeoutMs: Number(env.LLM_TIMEOUT_MS) || 25000 });
  throw new Error(`Unsupported LLM_PROVIDER "${provider}" (implemented: gemini)`);
}
