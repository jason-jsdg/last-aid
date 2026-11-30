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

export async function handleApi(request, env, fetchImpl = fetch) {
  const url = new URL(request.url);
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

  const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: transcriptionPrompt(hints) }, { inlineData: { mimeType, data: audio } }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 256, thinkingConfig: { thinkingBudget: 0 } },
    }),
  });
  if (!res.ok) {
    const status = res.status === 429 ? 429 : 502;
    return json({ error: res.status === 429 ? 'rate-limited' : 'upstream', status: res.status }, status);
  }
  const data = await res.json();
  const transcript = (data?.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return json({ transcript });
}
