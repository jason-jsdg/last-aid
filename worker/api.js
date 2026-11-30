// Server side of Last Aid: one endpoint that turns a voice clip into text
// with Gemini, the same approach as Endurance Logger (ADR-0003 there):
// audio inline + the runner's food names as spelling hints.
// The Gemini key lives in the Worker secret GEMINI_API_KEY, never on the phone.

export const GEMINI_MODEL = 'gemini-2.5-flash';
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

export async function callGemini(key, payload, fetchImpl = fetch) {
  const order = key.startsWith('AQ.') ? [ENDPOINTS[1], ENDPOINTS[0]] : ENDPOINTS;
  let last = { ok: false, status: 0, message: 'no endpoint tried' };
  for (const ep of order) {
    let res;
    try {
      res = await fetchImpl(ep.url(GEMINI_MODEL), {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(payload),
      });
    } catch (e) {
      last = { ok: false, status: 0, via: ep.via, message: String(e).slice(0, 200) };
      continue;
    }
    if (res.ok) return { ok: true, status: res.status, via: ep.via, data: await res.json() };
    const text = await res.text().catch(() => '');
    let message = text;
    try {
      message = JSON.parse(text)?.error?.message ?? text;
    } catch {
      /* not JSON */
    }
    last = { ok: false, status: res.status, via: ep.via, message: String(message).replaceAll(key, '***').slice(0, 300) };
    // Rate limits and server errors won't be fixed by the other endpoint.
    if (res.status === 429 || res.status >= 500) return last;
  }
  return last;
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
    const r = await callGemini(env.GEMINI_API_KEY, { contents: [{ role: 'user', parts: [{ text: 'Reply with the single word OK.' }] }], generationConfig: { maxOutputTokens: 5, thinkingConfig: { thinkingBudget: 0 } } }, fetchImpl);
    return json({ configured: true, ok: r.ok, via: r.via, status: r.status, keyType: env.GEMINI_API_KEY.startsWith('AQ.') ? 'service-account' : 'classic', message: r.ok ? undefined : r.message });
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
    generationConfig: { temperature: 0, maxOutputTokens: 256, thinkingConfig: { thinkingBudget: 0 } },
  }, fetchImpl);
  if (!r.ok) {
    const status = r.status === 429 ? 429 : 502;
    return json({ error: r.status === 429 ? 'rate-limited' : 'upstream', status: r.status, message: r.message }, status);
  }
  return json({ transcript: textOf(r.data) });
}
