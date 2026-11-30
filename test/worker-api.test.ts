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

describe('key types and the health check', () => {
  const okReply = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }));
  it('tries Vertex AI first for AQ. keys, and falls back when one endpoint refuses', async () => {
    const urls: string[] = [];
    const fake = async (url: string) => {
      urls.push(url);
      return url.includes('aiplatform') ? new Response(JSON.stringify({ error: { message: 'API key not valid. key AQ.secret' } }), { status: 403 }) : okReply();
    };
    const res = await handleApi(req(ok), { GEMINI_API_KEY: 'AQ.secret' }, fake);
    expect(res.status).toBe(200);
    expect(urls[0]).toContain('aiplatform.googleapis.com');
    expect(urls[1]).toContain('generativelanguage.googleapis.com');
  });
  it('reports a working key without exposing it', async () => {
    const res = await handleApi(new Request('https://last-aid.example.dev/api/health'), { GEMINI_API_KEY: 'AQ.secret' }, async () => okReply());
    const body = await res.json();
    expect(body).toMatchObject({ configured: true, ok: true, via: 'vertex-ai', keyType: 'service-account' });
    expect(JSON.stringify(body)).not.toContain('AQ.secret');
  });
  it('reports a refused key with Google’s reason, key redacted', async () => {
    const res = await handleApi(new Request('https://last-aid.example.dev/api/health'), { GEMINI_API_KEY: 'AIzaKEY' }, async () => new Response(JSON.stringify({ error: { message: 'API key AIzaKEY not valid' } }), { status: 400 }));
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.message).toContain('***');
    expect(JSON.stringify(body)).not.toContain('AIzaKEY');
  });
  it('says when no key is set', async () => {
    const res = await handleApi(new Request('https://last-aid.example.dev/api/health'), {}, async () => okReply());
    expect(await res.json()).toEqual({ configured: false });
  });
});

describe('model choice', () => {
  const okReply = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }));
  const gone = () => new Response(JSON.stringify({ error: { message: 'This model models/x is no longer available to new users.' } }), { status: 404 });
  it('uses gemini-3.8-flash first with a low thinking level', async () => {
    const calls: { url: string; body: { generationConfig: { thinkingConfig?: unknown } } }[] = [];
    await handleApi(req(ok), env, async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(init.body as string) });
      return okReply();
    });
    expect(calls[0].url).toContain('gemini-3.8-flash');
    expect(calls[0].body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
  });
  it('falls back to the next model when one is retired (404)', async () => {
    const urls: string[] = [];
    const res = await handleApi(new Request('https://last-aid.example.dev/api/health'), env, async (url: string) => {
      urls.push(url);
      return url.includes('3.8') ? gone() : okReply();
    });
    expect(await res.json()).toMatchObject({ ok: true, model: 'gemini-2.5-flash' });
    expect(urls.some((u) => u.includes('gemini-2.5-flash'))).toBe(true);
  });
  it('retries without thinking settings if a model rejects them', async () => {
    const bodies: { generationConfig: { thinkingConfig?: unknown } }[] = [];
    const res = await handleApi(req(ok), env, async (_url: string, init: RequestInit) => {
      const b = JSON.parse(init.body as string);
      bodies.push(b);
      return b.generationConfig.thinkingConfig ? new Response(JSON.stringify({ error: { message: 'thinking_level is not supported' } }), { status: 400 }) : okReply();
    });
    expect(res.status).toBe(200);
    expect(bodies.at(-1)!.generationConfig.thinkingConfig).toBeUndefined();
  });
  it('lets the GEMINI_MODEL variable pin a model', async () => {
    const urls: string[] = [];
    await handleApi(req(ok), { ...env, GEMINI_MODEL: 'gemini-9-flash' }, async (url: string) => {
      urls.push(url);
      return okReply();
    });
    expect(urls[0]).toContain('gemini-9-flash');
  });
});
