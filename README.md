# Last Aid

A pocket crew chief for solo ultrarunners. At each aid station it tells you what to take and what to expect in the next section. Between stations it reminds you to eat and drink. It works fully offline.

Built from [SPEC.md](SPEC.md) as an installable web app (PWA). Install it to your phone's home screen, open it once online, and it runs in airplane mode from then on.

Deploying: see [docs/deploy.md](docs/deploy.md) (Cloudflare Workers, `npm run deploy`).

## Run it

```bash
npm install
npm run dev        # local dev server
npm test           # engine unit tests (Vitest)
npm run build      # production build into dist/ (static files, host anywhere)
npm run preview    # serve the build, service worker included
```

Tap **+ Long run** to practice race-day fueling on a training run: pick a duration, optional refill stops, and go. Tap **Load demo race** to try a made-up 100-mile course with aid stations, cutoffs and a 30-hour goal.

## What's in it

| Spec | Where |
| --- | --- |
| Calculation engine (4.1 to 4.4): GPX to sections, effort-miles, goal plan, pace prediction, darkness overlap, supplies, gear, temperature lapse | `src/engine/` (pure TypeScript, no UI, no network), tests in `test/` |
| Pre-race setup: GPX import, aid stations, goal plan, food, targets and temperature bands, carry capacity, gear rules, sun times, weather download | Setup tabs |
| Try the card with fake arrival times (phase 0 page) | Setup, *Try the card* |
| Pre-race airplane-mode checklist | Setup, *Pre-race checklist* |
| Race mode: Start, I'm here, Leaving, Sleeping with wake alarm, pass through, undo, fix times | Race mode |
| Aid Station Card read aloud, checkboxes, reasons, *Why?* | Race mode at a station |
| Intake alarms with doses, distinct vibrations, Done / Skip / Snooze, carry missed dose, paused at stations | Alarms tab and race mode |
| Skipped doses stay in the pack and reduce the next card; behind-on-carbs warning | Engine `estimateCarrying`, `buildCard` |
| Quick log, "feeling bad" with location, hold-to-talk voice logging with audio backup | Race mode |
| Optional GPS auto-arrival | Settings |
| Export JSON and CSV, match a recorded Strava or Garmin GPX by time, predicted vs actual, prompt for AI analysis | Review |

## Choices worth knowing

- **Web app, not Expo.** You asked for a web app, so this is React + Vite + TypeScript with a service worker. The engine is framework-free and would drop straight into an Expo app later.
- **Safety rules from the spec are enforced in the engine.** Supplies use the slow case and always round up. "Still in pack" only counts doses you explicitly skipped (or adjust by hand), so the app never assumes you have more than you do.
- **Goal plan.** A goal finish is spread across sections by effort-miles after subtracting planned stop time per station type. An optional fade makes later miles slower. Once you tap Start, plan comparisons use your actual start.
- **Shown ETAs** are the likely to slow range, rounded to 5 minutes (slow end rounded up). Fast is in *Why?*.
- **Data stays on the phone** (IndexedDB). The only network call is the optional forecast download from Open-Meteo during setup, which sends station coordinates.

## Platform limits (read before race day)

- **Alarms need the app open.** Browsers can't schedule notifications for a closed web app. Alarms fire while Last Aid is open, including with the screen locked on Android. On iPhone keep it in the foreground; the *Keep screen on* toggle helps at a battery cost. A native wrapper with local notifications is the fix if this matters (the spec's Expo route).
- **Voice logging** uses the browser's speech recognition and asks for on-device processing where supported. Offline support varies by phone. When it fails, the audio clip is saved to fix after the race.
- **Read-aloud** uses system voices. The checklist warns if no on-device voice is installed.
- Test everything with the pre-race checklist in airplane mode on the phone you'll carry.
