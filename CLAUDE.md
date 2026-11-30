# CLAUDE.md

Read this first. It carries the context from the build conversation so work can continue without starting over. The full product spec is `SPEC.md`.

## Project

Last Aid is a pocket crew chief for solo ultrarunners. At each aid station it tells the runner exactly what to take and what to expect in the next section. Between aid stations it reminds them to eat and drink on a schedule. It must work completely offline, because most ultra courses have no cell coverage.

Jason Garcia is the builder and the first user: a TPM with a developer past and multiple 100 and 200+ mile finishes (AZ Monster 300, Cocodona 250, Badger 100, Orcas 100). At 200s he usually has no crew or pacers, and late in a race basic math gets close to impossible. Hydration ended his Moab 240 and poor fueling caused stomach problems at Badger 100.

## Working with Jason

- Jason is often on his Android phone (Brave browser). Keep replies short, readable and copy-paste friendly. Put anything he needs to paste in its own code block.
- When he needs to do something in a third-party dashboard (Cloudflare, Google), give step-by-step taps for the screen as it is now. Dashboards change; if he sends a screenshot, follow what it shows.
- Ask before any big architecture decision.
- Writing style: do not use the long dash character. Use semicolons and colons sparingly. Do not overuse the word "honest" in phrases like "to be honest".
- When correcting yourself, say it in one short line. No long explanation of what went wrong.
- Do not make unrequested changes outside the task at hand.

## Stack

- TypeScript, React 19, Vite 6, Vitest. Installable PWA through `vite-plugin-pwa` (generateSW, plus `public/sw-actions.js` for notification buttons).
- State in Zustand, persisted to IndexedDB on the device (`idb-keyval`). No server, no database, no accounts.
- Sun times with `suncalc`. GPX parsing is hand-written (`src/engine/gpx.ts`), no DOM needed.
- Hosting: Cloudflare Workers on the free plan, same account as the coaching app. See Deploy below.
- The spec suggested Expo. Jason asked for a web app, so this is a PWA. The engine has no React or browser dependencies, so it can move into an Expo app later if web alarms fall short.

## Layout

- `src/engine/`: the calculation engine. Pure TypeScript, no UI, no network. Course sections, effort-miles, goal plan, pace prediction, darkness, supplies, gear, alarm doses, voice parsing, and the Aid Station Card (`race.ts` `buildCard`).
- `src/state/`: the store (`store.ts`), device APIs (`device.ts`: speech, vibration, notifications, wake lock, mic, GPS, forecast fetch), and the in-page alarm runner (`alarms.ts`).
- `src/ui/Companion.tsx`: the floating companion, adapted from Endurance Logger's Sadiga button (`jason-jsdg/endurance-logger`, `SadigaButton` + `CompanionRadial` + submenu sheet). It lives on the planning pages (home, setup, long run form, review), never in race mode: race mode is execution only, with no menus. TAP shows the page's primary actions in a sheet (home: Long run, New race). HOLD (330 ms) opens the compass: menus, navigation and settings (setup: Sections submenu, Review, Duplicate, Home, Delete pinned). Drag moves it and it snaps to the nearest side. New planning-page actions go into the button, not new on-page buttons.
- `src/ui/`: `App.tsx` (hash router and the global alarm overlay), `screens/` (Races, Setup, RaceMode, QuickLog, PostRace), `setup/` (one file per setup tab), `CardView.tsx`, `kit.tsx` (form inputs with unit conversion).
- `test/engine.test.ts`: engine unit tests. `src/engine/sample.ts`: the made-up Juniper Loop 100 demo course, also used as a test fixture.
- `scripts/bundle-worker.mjs`: packs `dist/` into `build/worker.js` for deploy.

## Rules for the code

- Offline first. Nothing in race mode may need the network. Network calls: the optional forecast download from Open-Meteo in setup (only when tapped), and voice-clip transcription through our own Worker, which waits for signal and never blocks race mode.
- Plan for the slow case. Supplies are always sized for the slow predicted time and always rounded up. Running out is far worse than carrying an extra gel.
- Be conservative about what is in the pack. "Still in pack" only counts doses the runner skipped or added by hand. Never assume they have more than that.
- The runner sets the targets; the app does the math. Show defaults, but never present them as nutrition or medical advice.
- Every recommendation needs a one-line reason the runner can trust, and the full math goes under "Why?".
- Designed for a fried brain: big text, few choices, one-tap actions, important things read aloud. No math or paragraphs for the runner in race mode.
- Internal units are imperial: miles, feet, °F, minutes, epoch ms. Fluid is ml. Convert only at display (`src/engine/units.ts`). Metric is a display option.
- Times show in the race's time zone (`src/engine/time.ts`), not the phone's.
- Keep calculations in `src/engine/` with unit tests. Write the test first for anything that changes a number on the card.
- Save the battery: manual taps by default, GPS only when the runner turns on auto-arrival.
- Never commit secrets. The Cloudflare token lives in the environment's network secrets.
- Before committing: `npm run typecheck && npm test && npm run build`.

## Deploy

- Standing rule from Jason: every change must be observable on the web app. When a change is done and checks pass, deploy it and merge to `main` in the same turn, then tell Jason the version shown at the bottom of the home screen (commit hash and build time) so he can confirm his phone has it. If a phone still shows an old version, close the app fully and reopen it with signal.
- Live at https://last-aid.jasongarcia.workers.dev. `main` is what's deployed.
- `npm run deploy` typechecks, tests, builds, bundles and deploys. In a Claude Code cloud session, run it as:
  ```
  CLOUDFLARE_API_TOKEN=proxy-injected WRANGLER_SEND_METRICS=false npm run deploy
  ```
  The session proxy swaps in the real token ("Last Aid deploy", saved on the Last Aid environment, expires Feb 27, 2027).
- The app is packed into the Worker script instead of using Workers static assets, because the asset upload fails behind the cloud proxy (401). Details in `docs/deploy.md`.
- This session cannot open `workers.dev` pages, so check a deploy by running `build/worker.js` locally, then ask Jason to open the link on his phone.

## Platform limits (known)

- Web apps cannot schedule notifications for when they are closed. Alarms fire while Last Aid is open (Android: also with the screen locked; iPhone: app in the foreground, "Keep screen on" helps). If this is not good enough in real use, the fix is a native wrapper with local notifications.
- Voice logging (decided Nov 30, 2026, same approach as Endurance Logger ADR-0003): every voice log is recorded. The browser's own speech-to-text is tried first where it works (Chrome; on-device only when the speech pack is ready). Otherwise the clip goes to `/api/transcribe` (`worker/api.js`), which calls Gemini on the Gemini API (Vertex only if the key is refused; Jason's AQ. key gets 403 from Vertex). Models fastest first: `gemini-flash-lite-latest` (0.7 to 1.4 s in tests), then `gemini-3.8-flash`, `gemini-flash-latest`, `gemini-2.5-flash` on a busy or retired model; Worker variable `GEMINI_MODEL` pins one. Request logs are on (Workers observability), readable via the telemetry query API with the audio inline and the runner's food names as spelling hints. The key is the Worker secret `GEMINI_API_KEY`, never on the phone. Without signal the clip waits as a pending note and is logged when the phone is back online (`src/state/transcribe.ts` `flushPending`), timed to when it was spoken. Brave blocks browser speech-to-text, so in Brave every voice log goes through Gemini.
- Read-aloud uses system voices. The pre-race checklist warns when there is no on-device voice.

## Guided setup, pacing and conditions (Nov 30, 2026)

- Jason: "this app should do a lot of the legwork to populate these fields and not the user." New races open a 4-step guided setup (`src/ui/screens/Wizard.tsx`, route `#/race/:id/wizard/:step`): course (GPX, or distance + climbing + aid station miles), start and pace, fuel, plan. Food, rates, alarms and condition profile copy from the latest race (`raceFromTemplate`). The old pages stay as "Adjust" (Sections in the button's hold menu).
- Pacing (`src/engine/pacing.ts`): goal time, past results, or paces at distances. Results and paces are points fitted with Riegel T = a·E^k on effort-miles (k clamped 1.02 to 1.45, default 1.12 with one point). Results include stops, so in results/paces mode the model's whole-course time is the finish and planned stops come out of it. A goal time keeps the fitted k.
- Conditions (`src/engine/conditions.ts`): the runner sets normal rates (about 60°F) and a profile first (sweat light/average/heavy, salty sweater, heat-sensitive stomach, which adjustments). Each section adjusts automatically for heat, sun (forecast only), humidity, cold/night, altitude above 7,000 ft and steep climbing, with reasons on the card and in Why. Rates at departure are saved on the station log and used by alarms (`currentRates`). Rule-of-thumb estimates, every adjustment can be turned off.
- Forecasts download automatically (`src/state/forecast.ts`) when a race is within ~15 days and the phone is online; humidity and cloud cover included.

## Food and nutrients (Nov 30, 2026)

- Foods carry a serving label, calories, carbs, fat, protein, sodium, potassium, calcium, chloride, magnesium and fluid (`src/engine/nutrients.ts` lists them once; totals, the card's Why and Review's Fueling read from it). Calories can be filled from macros (4/9/4). Targets stay carbs, fluid and sodium; the other nutrients are tracked and shown, not targeted.
- The food list is a compact list with a tap-to-edit form (`FoodList` in `src/ui/setup/FoodTab.tsx`), also embedded in step 3 of the guided setup.

## Current status (Nov 2026)

- Phase 0 (engine and tests) and Phase 1 (offline MVP) are built, and most of Phase 2: quick log, voice logging, intake feeding back into the card, sleep mode, optional GPS arrival. Phase 3 has export, matching a recorded GPX by time, predicted vs actual, and a "Copy for AI analysis" prompt.
- Deployed and working on Jason's phone. Not yet tested on a long training run.
- Long runs for practice (`src/engine/longrun.ts`, `src/ui/screens/LongRunNew.tsx`): a quick run planned by time (distance optional) with optional refill stops, food, targets and alarms copied from the latest race, an End run button, and a Fueling summary on the review page (intake per moving hour vs targets, alarms done and skipped). Timed sections use `effortMilesOverride` = planned minutes ÷ default pace so actual vs plan still works. Practice is a core use: rehearse race-day fueling before the race.

## Next steps

1. Use a long run in airplane mode as the first real test: alarms with the screen locked, the watch mirroring them, the card, and voice logging.
2. Tune from real use: card wording, alarm reliability, battery.
3. Open questions from the spec (section 7): aid station import, learning stop time and night factor, course changes mid-race, water sources for desert races.
