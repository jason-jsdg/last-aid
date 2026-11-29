# Deploy

Last Aid is a static site served by a Cloudflare Worker (assets only, no database), the same way as the coaching app. It is served at `https://last-aid.<your-subdomain>.workers.dev`.

## Needs

- A Cloudflare API token with **Workers Scripts Write** and **Account Settings Read**.
- In a Claude Code cloud session: save the token on the environment (environment menu, Edit, Network secrets, host `api.cloudflare.com`), or as the `CLOUDFLARE_API_TOKEN` environment variable plus `api.cloudflare.com` in allowed hosts. Start a new session afterwards.
- On a laptop: `npx wrangler login` instead of a token.

## Deploy

```
npm install
npm run deploy     # typecheck, tests, build, wrangler deploy
```

Open the `workers.dev` URL it prints, then on the phone: open it once while online and Add to Home Screen. From then on it runs offline.

## Notes

- `public/_headers` stops `sw.js` from being cached, so phones pick up new versions on the next online open.
- No data leaves the phone. The URL is public, but each visitor only sees races stored on their own device.
