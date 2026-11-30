# Deploy

Last Aid is a static app served by a Cloudflare Worker (no database), on the same account as the coaching app. Live at https://last-aid.jasongarcia.workers.dev.

`npm run deploy` builds `dist/`, then `scripts/bundle-worker.mjs` packs those files into `build/worker.js`, which serves them. We bundle instead of using Workers static assets because the asset upload step fails behind the Claude Code cloud proxy (it swaps the upload's own auth for the saved token, giving a 401).

## Needs

- A Cloudflare API token with **Workers Scripts Write** and **Account Settings Read**.
- Token: "Last Aid deploy" (Edit Cloudflare Workers template), expires Feb 27, 2027.
- In a Claude Code cloud session: save the token on the environment (environment menu, Edit, Network secrets, host `api.cloudflare.com`), or as the `CLOUDFLARE_API_TOKEN` environment variable plus `api.cloudflare.com` in allowed hosts. Start a new session afterwards.
- On a laptop: `npx wrangler login` instead of a token.

## Gemini key (voice logging)

Voice clips are turned into text by `/api/transcribe` in the Worker, which reads the secret `GEMINI_API_KEY`. Without it the endpoint answers 503 and voice notes wait. Add or rotate it in the Cloudflare dashboard: Workers & Pages, `last-aid`, Settings, Variables and Secrets, Add, type Secret, name `GEMINI_API_KEY`. No redeploy needed. Either key type works: classic `AIza...` keys (AI Studio or Cloud Console) go to the Gemini API, newer `AQ....` service-account keys go to Vertex AI first; the Worker falls back to the other endpoint if one refuses. In Cloud Console, restrict the key to Generative Language API (and Vertex AI API for an `AQ.` key), no application restriction. Check it with Pre-race checklist, Speech-to-text server works, Test (calls `/api/health`, which never returns the key).

## Deploy

```
npm install
npm run deploy     # typecheck, tests, build, wrangler deploy
```

Open the `workers.dev` URL it prints, then on the phone: open it once while online and Add to Home Screen. From then on it runs offline.

## Notes

- The Worker sends `no-cache` for everything except hashed files in `/assets/`, so phones pick up new versions on the next online open.
- In a cloud session, run wrangler with `CLOUDFLARE_API_TOKEN=proxy-injected` (the proxy swaps in the real token).
- No data leaves the phone. The URL is public, but each visitor only sees races stored on their own device.
