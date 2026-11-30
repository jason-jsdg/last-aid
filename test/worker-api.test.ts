import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { handleApi, transcriptionPrompt, GEMINI_MODEL } from '../worker/api.js';

const req = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://last-aid.example.dev/api/transcribe', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://last-aid.example.dev', ...headers },
    body: JSON.stringify(body),
  });
const env = { GEMINI_API_KEY: 'test-key' };
const ok = { audio: 'AAAA', mimeType: 'audio/webm;codecs=opus', hints: ['Gel', 'Tailwind bottle', 'Maurten'] };

describe('transcribe endpoint', () => {
  it('sends the clip and spelling hints to Gemini and returns the words', async () => {
    let sent: { url: string; init: RequestInit } | undefined;
    const fake = async (url: string, init: RequestInit) => {
      sent = { url, init };
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: ' two Maurten gels\n' }] } }] }));
    };
    const res = await handleApi(req(ok), env, fake);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ transcript: 'two Maurten gels' });
    expect(sent!.url).toContain(`/models/${GEMINI_MODEL}:generateContent`);
    expect((sent!.init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key');
    expect(sent!.url).not.toContain('test-key');
    const payload = JSON.parse(sent!.init.body as string);
    expect(payload.contents[0].parts[1].inlineData).toEqual({ mimeType: 'audio/webm', data: 'AAAA' });
    expect(payload.contents[0].parts[0].text).toContain('EXACT spellings shown here: Gel, Tailwind bottle, Maurten');
  });
  it('says when the server has no key', async () => {
    const res = await handleApi(req(ok), {}, async () => new Response('{}'));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'not-configured' });
  });
  it('refuses other sites, bad input and huge clips', async () => {
    const never = async () => {
      throw new Error('should not call Gemini');
    };
    expect((await handleApi(req(ok, { origin: 'https://evil.example' }), env, never)).status).toBe(403);
    expect((await handleApi(req({ audio: '', mimeType: 'audio/webm' }), env, never)).status).toBe(400);
    expect((await handleApi(req({ audio: 'AAAA', mimeType: 'text/html' }), env, never)).status).toBe(400);
    expect((await handleApi(req({ ...ok, audio: 'A'.repeat(3_000_001) }), env, never)).status).toBe(413);
  });
  it('passes on rate limits', async () => {
    const res = await handleApi(req(ok), env, async () => new Response('{}', { status: 429 }));
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ error: 'rate-limited' });
  });
  it('prompt handles an empty food list', () => {
    expect(transcriptionPrompt([])).toContain('(none)');
  });
});
