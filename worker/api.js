// Server side of Last Aid: one endpoint that turns a voice clip into text
// with Gemini, the same approach as Endurance Logger (ADR-0003 there):
// audio inline + the runner's food names as spelling hints.
// The Gemini key lives in the Worker secret GEMINI_API_KEY, never on the phone.

// Newest first. Google retires models for new accounts (2.5 Flash is closed
// to new users as of Nov 2026), so fall back down the list on a 404. Set the
// Worker variable GEMINI_MODEL to pin one without a code change.
// Fastest first. Measured Nov 30, 2026 from the Worker: Flash-Lite answered
// in 0.7 to 1.4 s every time while 3.8 Flash and flash-latest were 503/429 or
// timed out. A short food log with spelling hints doesn't need a bigger model;
// they stay as fallbacks. The -latest aliases track Google's current models.
export const GEMINI_MODELS = ['gemini-flash-lite-latest', 'gemini-3.8-flash', 'gemini-flash-latest', 'gemini-2.5-flash'];
export const GEMINI_MODEL = GEMINI_MODELS[0];
const MAX_AUDIO_B64 = 3_000_000; // about 2 minutes of compressed audio
const MAX_HINTS = 200;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

export function transcriptionPrompt(hints) {
  const list = hints.length ? hints.join(', ') : '(none)';
  return [
    'Transcribe this short voice note from an ultrarunner logging what they just ate or drank during a run.',
    'Return only the words spoken, as plain text. No quotes, no commentary.',
    'If there is no speech, return nothing.',
    `If the audio mentions any of these food, drink or brand names, use the EXACT spellings shown here: ${list}. Do not invent or paraphrase these names.`,
  ].join('\n');
}

// Google issues two kinds of key: classic "AIza..." keys (Gemini API) and
// newer "AQ..." keys bound to a service account (Vertex AI). Try the Gemini
// API first, then Vertex AI, so either kind works.
export const ENDPOINTS = [
  { via: 'gemini-api', url: (m) => `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent` },
  { via: 'vertex-ai', url: (m) => `https://aiplatform.googleapis.com/v1/publishers/google/models/${m}:generateContent` },
];

/** Thinking settings differ by model generation; keep thinking minimal for a plain transcript. */
function withThinking(payload, model) {
  const gen = { ...(payload.generationConfig ?? {}) };
  delete gen.thinkingConfig;
  gen.thinkingConfig = /gemini-2\./.test(model) ? { thinkingBudget: 0 } : { thinkingLevel: 'low' };
  return { ...payload, generationConfig: gen };
}
function withoutThinking(payload) {
  const gen = { ...(payload.generationConfig ?? {}) };
  delete gen.thinkingConfig;
  return { ...payload, generationConfig: gen };
}

const BUSY = (status) => status === 429 || status === 500 || status === 503 || status === 504;

// Hard limits so a slow Google never leaves the runner waiting.
const CALL_TIMEOUT_MS = 8_000;
export const TOTAL_BUDGET_MS = 25_000;

export async function callGemini(key, payload, fetchImpl = fetch, models = GEMINI_MODELS, retryDelayMs = 1500, budgetMs = TOTAL_BUDGET_MS) {
  const deadline = Date.now() + budgetMs;
  const timeLeft = () => deadline - Date.now();
  let last = { ok: false, status: 0, message: 'no model tried' };
  for (const model of models) {
    if (timeLeft() < 2000) return { ...last, status: last.status || 504, message: last.message || 'Timed out waiting for Google.' };
    let r = await callModel(key, model, withThinking(payload, model), fetchImpl, timeLeft);
    // Overloaded: one short retry, but only on the last model (otherwise the next model is faster).
    if (!r.ok && BUSY(r.status) && model === models[models.length - 1] && timeLeft() > retryDelayMs + 4000) {
      await new Promise((res) => setTimeout(res, retryDelayMs));
      r = await callModel(key, model, withThinking(payload, model), fetchImpl, timeLeft);
    }
    // A model that rejects the thinking setting still works without it.
    if (!r.ok && r.status === 400 && /thinking/i.test(r.message ?? '')) r = await callModel(key, model, withoutThinking(payload), fetchImpl, timeLeft);
    if (r.ok) return { ...r, model };
    last = { ...r, model };
    // A retired (404) or busy model is worth trying the next one; a bad key is not.
    if (r.status !== 404 && !BUSY(r.status)) return last;
  }
  return last;
}

async function callModel(key, model, payload, fetchImpl, timeLeft = () => CALL_TIMEOUT_MS) {
  // Gemini API first for every key type: Vertex refused the AQ. key with 403
  // on every call. Vertex is tried only when the Gemini API refuses the key.
  let last = { ok: false, status: 0, message: 'no endpoint tried' };
  let notFound;
  for (const ep of ENDPOINTS) {
    if (ep !== ENDPOINTS[0] && !(last.status === 401 || last.status === 403)) break;
    const limit = Math.min(CALL_TIMEOUT_MS, timeLeft() - 500);
    if (limit < 1500) return { ok: false, status: 504, via: ep.via, message: 'Timed out waiting for Google.' };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), limit);
    const t0 = Date.now();
    let res;
    try {
      res = await fetchImpl(ep.url(model), {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(payload),
        signal: ctl.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      const timedOut = ctl.signal.aborted;
      console.log(JSON.stringify({ gemini: model, via: ep.via, status: timedOut ? 'timeout' : 'fetch-error', ms: Date.now() - t0 }));
      last = { ok: false, status: timedOut ? 504 : 0, via: ep.via, message: timedOut ? `No answer from Google in ${Math.round(limit / 1000)} s.` : String(e).slice(0, 200) };
      if (timedOut) return last; // slow, not refused: don't double the wait on the other endpoint
      continue;
    }
    clearTimeout(timer);
    console.log(JSON.stringify({ gemini: model, via: ep.via, status: res.status, ms: Date.now() - t0 }));
    if (res.ok) return { ok: true, status: res.status, via: ep.via, data: await res.json() };
    const text = await res.text().catch(() => '');
    let message = text;
    try {
      message = JSON.parse(text)?.error?.message ?? text;
    } catch {
      /* not JSON */
    }
    last = { ok: false, status: res.status, via: ep.via, message: String(message).replaceAll(key, '***').slice(0, 300) };
    if (res.status === 404) notFound = last;
    // Rate limits and server errors won't be fixed by the other endpoint.
    if (res.status === 429 || res.status >= 500) return last;
  }
  // If either endpoint said the model doesn't exist, report that so the next model is tried.
  return notFound && last.status !== 404 && (last.status === 401 || last.status === 403) ? notFound : last;
}

export function modelsFor(env) {
  const pinned = env && typeof env.GEMINI_MODEL === 'string' && env.GEMINI_MODEL.trim();
  return pinned ? [pinned, ...GEMINI_MODELS.filter((m) => m !== pinned)] : GEMINI_MODELS;
}

function textOf(data) {
  return (data?.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function handleApi(request, env, fetchImpl = fetch) {
  const url = new URL(request.url);
  if (url.pathname === '/api/health') {
    // Checks the key with a tiny text call. Never returns the key.
    if (!env || !env.GEMINI_API_KEY) return json({ configured: false });
    const r = await callGemini(env.GEMINI_API_KEY, { contents: [{ role: 'user', parts: [{ text: 'Reply with the single word OK.' }] }], generationConfig: { maxOutputTokens: 64 } }, fetchImpl, modelsFor(env), env.RETRY_DELAY_MS ?? 1500);
    return json({ configured: true, ok: r.ok, via: r.via, model: r.model, status: r.status, keyType: env.GEMINI_API_KEY.startsWith('AQ.') ? 'service-account' : 'classic', message: r.ok ? undefined : r.message });
  }
  if (url.pathname !== '/api/transcribe') return json({ error: 'not-found' }, 404);
  if (request.method !== 'POST') return json({ error: 'method' }, 405);
  // Only the app itself may call this (a light guard against drive-by use).
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return json({ error: 'forbidden' }, 403);
  if (!env || !env.GEMINI_API_KEY) return json({ error: 'not-configured' }, 503);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'bad-request' }, 400);
  }
  const audio = typeof body.audio === 'string' ? body.audio : '';
  const mimeType = typeof body.mimeType === 'string' && /^audio\/[\w.+-]+$/.test(body.mimeType.split(';')[0]) ? body.mimeType.split(';')[0] : '';
  if (!audio || !mimeType) return json({ error: 'bad-request' }, 400);
  if (audio.length > MAX_AUDIO_B64) return json({ error: 'too-long' }, 413);
  const hints = Array.isArray(body.hints)
    ? body.hints.filter((h) => typeof h === 'string' && h.length < 60).slice(0, MAX_HINTS)
    : [];

  const r = await callGemini(env.GEMINI_API_KEY, {
    contents: [{ role: 'user', parts: [{ text: transcriptionPrompt(hints) }, { inlineData: { mimeType, data: audio } }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 1024 },
  }, fetchImpl, modelsFor(env), env.RETRY_DELAY_MS ?? 1500);
  if (!r.ok) {
    const status = r.status === 429 ? 429 : 502;
    return json({ error: r.status === 429 ? 'rate-limited' : 'upstream', status: r.status, message: r.message }, status);
  }
  return json({ transcript: textOf(r.data) });
}
