# Last Aid: a pocket crew chief for solo ultrarunners

*Product and technical spec, written to be handed to another Claude instance to plan and build.*

---

## 1. Context

**Who's building it.** A technical program manager with a past as a developer (Python, JavaScript, TypeScript, front ends, back ends, APIs). An experienced ultrarunner with multiple 100 and 200+ mile finishes, including AZ Monster 300, Cocodona 250, Badger 100 and Orcas 100.

**The problem.** At 200-mile races this runner usually has no crew or pacers. At every aid station they have to work out, alone and on no sleep, how long the next section will take, how many carbs, how much fluid and how much sodium to carry, and what gear they need (headlamp, warm layers). Late in a 200, rational decisions and basic math become close to impossible. Mistakes here (running out of water, carrying no headlamp into the night, under-fueling) end races. Their own race notes mention hydration ending a race (Moab 240) and stomach problems from poor fueling (Badger 100).

**The product.** A phone app that acts as the runner's crew chief. At each aid station it tells the runner exactly what to take and what to expect in the next section. Between aid stations it reminds them to eat and drink on a schedule. **It must work completely offline**, because most ultra courses have little or no cell coverage.

**Who else it's for.** Any ultrarunner who goes uncrewed for all or part of a race. Uncrewed running is common at 200-mile events.

---

## 2. Core principles

1. **Offline first.** Nothing in race mode may need a network connection. All data is loaded before the race. Syncing and analysis happen after.
2. **Designed for a fried brain.** Big text, very few choices, one-tap actions, and everything important read aloud. The runner should never have to do math or read a paragraph.
3. **Plan for the slow case.** Supplies are always sized for the slow end of the predicted section time, and they're rounded up. Running out is far worse than carrying an extra gel.
4. **The runner sets the targets, the app does the math.** Carb, fluid and sodium rates come from the runner. The app does not give medical or nutrition advice.
5. **Save the battery.** The phone may need to last 4 to 5 days with limited charging. Default to manual taps and minimal GPS use.

---

## 3. Features

### 3.1 Pre-race setup (done with internet, before the race)

- **Course.** Import a GPX file of the course. Compute distance and elevation gain and loss for each section between aid stations.
- **Aid stations.** A list with name, mile marker, coordinates (taken from the GPX or entered by hand), type (water only, full aid, drop bag, sleep station) and cutoff time if there is one.
- **Goal plan.** Either a goal finish time, which the app spreads across sections by effort, or a goal time for each section entered by hand.
- **Food list.** The runner's own items with calories, carbs (g), sodium (mg) and fluid (ml) per serving. Examples: gel, Tailwind bottle, salt cap, burrito.
- **Hourly targets.** Carbs g/h, fluid ml/h, sodium mg/h. Optionally split by temperature band (for example, more fluid when it's above 80°F).
- **Carry capacity.** Total fluid capacity (for example, 2 × 500 ml soft flasks plus a 1.5 L bladder) and a soft limit on how much food fits.
- **Gear rules.** Thresholds set by the runner, with sensible defaults (see 4.4).
- **Sun times.** Sunrise, sunset and civil twilight for each race day at each aid station location. Calculated locally with a library such as `suncalc`, so no internet is needed.
- **Weather (optional).** Download an hourly forecast for the race window and store it. Treat it as stale and approximate once the race is underway.
- **Pre-race checklist.** Run an airplane-mode test: alarms fire, voice logging works offline (if enabled), notifications get through Do Not Disturb and Focus, and the watch mirrors notifications.

### 3.2 Race mode: arriving at an aid station

1. The runner taps **"I'm here"** (the main method). Optionally, a GPS geofence around the aid station's coordinates can log arrival automatically. GPS works without cell signal, but uses battery.
2. The app records the arrival time and computes the actual pace for the section just finished.
3. It predicts the next section as a range (fast, likely, slow). See 4.1.
4. It compares against the goal plan and the cutoff, for example: "50 min behind plan. 3h40 ahead of cutoff."
5. It produces the **Aid Station Card** (3.3).
6. The runner taps **"Leaving"** when they head out. Time spent at the aid station is logged and the next prediction starts from the departure time.

### 3.3 The Aid Station Card

One screen, large type, and read aloud with text-to-speech when it opens. Example:

```
NEXT: Fry Pan Aid (mile 178.4), 13.1 mi, +3,200 ft
ETA: 4h10 to 5h00  (arrive 11:40pm to 12:30am)
Status: 50 min behind plan. 3h40 ahead of cutoff.

TAKE
[ ] 5 gels
[ ] 1 Tailwind bottle
[ ] 1.5 L water  (fill everything, next water is 13 mi)
[ ] 3 salt caps

GEAR
[ ] Headlamp + spare battery  (dark from 7:40pm, about 3 of your 5 hours)
[ ] Jacket  (about 38°F at the high point)
[ ] Gloves
```

- Each line is a checkbox the runner ticks while packing.
- Gear lines include a short reason so the runner can trust the call.
- A "Why?" button shows the math for anyone who wants it.

### 3.4 Periodic intake alarms

- The runner picks an interval for each type: 20, 30, 40 minutes, or a custom value. Carbs, fluid and sodium can each have their own interval, or all can share one.
- Each alarm states the dose for that interval, computed from the hourly targets. Example: 80 g/h carbs on a 30-minute alarm becomes "Take 40g: 2 gels."
- A distinct vibration pattern for each type, so the runner can tell them apart without looking.
- One-tap responses: **Done**, **Skip**, **Snooze 5 min**.
- Skipped doses are logged. Optionally, the next alarm can add the missed amount.
- Alarms pause automatically between "I'm here" and "Leaving," and during a "Sleeping" state with a wake-up alarm.
- Alarms show up on a paired Apple Watch or Garmin through standard phone notification mirroring over Bluetooth, which doesn't need internet.
- **Feedback into the card.** Logged intake changes the next Aid Station Card. Skipped gels mean they're still in the pack, so the app subtracts them from "take." If the runner is behind on carbs, the card says so.

### 3.5 Intake logging (optional, phase 2)

- Big buttons for the runner's most common foods, plus "+ water" and a "feeling bad" button that records time and location for the post-race review.
- **Voice logging.** Hold a button (or an earbud button) and say "two gels and a Tailwind." See 5.3.
- Each entry is confirmed aloud: "Logged 2 gels and Tailwind, 300 calories."
- Anything the app can't parse is saved as an audio clip with a timestamp, to fix after the race.

### 3.6 After the race (online)

- Export everything: arrivals, departures, intake, skips, "feeling bad" markers.
- Match timestamps against the Strava or Garmin track to place every entry on the course by mile.
- Analysis, which is where AI can help: intake versus target over time, how low points relate to fueling gaps, how predicted section times compare to actual times. Use this to tune the runner's defaults for the next race.

---

## 4. Calculations

All of these should live in a pure TypeScript module with no UI and no network dependencies, with thorough unit tests.

### 4.1 Section time prediction

**Effort-miles** make flat and hilly sections comparable:

```
effort_miles = miles + gain_ft / 528
```

(This treats 100 m of climbing as roughly 1 km of flat running. Make the constant configurable. Descent can be added later as an optional factor.)

**Current effort pace** is a weighted blend of the most recent completed sections' moving pace (minutes per effort-mile), not counting time spent at aid stations:

```
current_pace = 0.5 * last + 0.3 * second_last + 0.2 * third_last
```

- **Early in the race,** with fewer than 2 or 3 completed sections, blend toward the goal-plan pace. Shift the weight to actual data as sections come in.
- **Night factor.** Multiply by a night adjustment for any part of the section in darkness. Default +5%, configurable, and later learned from the runner's own history.
- **Range.**
  - likely = effort_miles × current_pace × night_factor
  - fast = likely × 0.9
  - slow = likely × 1.2
  - The multipliers are configurable. Widen the range later in the race if you want.

**Supporting data point.** An analysis of this runner's AZ Monster 300 GPS track showed moving effort-pace fell from about 11 to about 17 min per effort-mile over the first 100 miles, then stayed roughly flat (15 to 18) for the remaining 200 miles. Time spent stopped grew a lot in the second half. So in long races, recent sections predict the next one well, and stop time is where most of the uncertainty is. At Badger 100 the fade was steadier, slowing from 8 to 13 min per effort-mile over the race.

### 4.2 Goal and cutoff comparison

- Behind or ahead of plan = actual arrival time minus planned arrival time.
- Cutoff margin = cutoff at the next station minus the predicted **slow** arrival. Warn clearly if the margin is under a set threshold (for example, 1 hour), and urgently if the slow case misses the cutoff.

### 4.3 Supply calculation

For each nutrient (carbs, fluid, sodium):

```
needed = target_per_hour * slow_hours
still_carrying = items left over from the last section (from skipped or logged intake)
to_take = needed - still_carrying
```

- Convert `to_take` into whole servings of the runner's food items and round **up**.
- **Fluid.** If the amount needed is more than the carry capacity, say so plainly: "Fill everything. This is 0.5 L short of the slow case. Ration after hour 4." Optionally support water sources along a section.
- **Temperature.** If temperature bands are set, use the band that matches the forecast for the section.
- Sleep stations and long stops don't change intake needs while moving, but the card can remind the runner to eat a real meal there.

### 4.4 Gear logic

**Darkness.** Compute the overlap between the section's time window `[depart, slow_arrival]` and the dark periods (sunset to sunrise, or civil dusk to civil dawn, configurable) at the section's location.

- Any darkness → headlamp.
- Dark time above a threshold (for example, 2 hours) or a slow arrival after midnight → spare battery or backup light.
- Darkness ends within a short time after departure → "Headlamp only for the first 40 min. Can stash it after sunrise."
- Section ends in daylight after a night → suggest sunglasses and sun protection if the runner set those rules.

**Temperature.** Take the forecast hourly temperature at the aid station elevation (if downloaded) and adjust for the section's highest point:

```
temp_at_high_point = temp_at_station - 3.5°F * (high_point_ft - station_ft) / 1000
```

- Below the jacket threshold (default 45°F) → jacket.
- Below the gloves and hat threshold (default 35°F) → gloves and hat.
- Rain in the forecast → rain shell.
- Without a forecast, fall back to a simple day/night rule and say the call is less certain.

All thresholds are editable. These are suggestions, and the runner has the final say.

---

## 5. Technical approach

### 5.1 Stack (suggested)

- **Expo (React Native) with TypeScript.** Matches the builder's existing skills and covers iOS and Android.
- **Local database.** `expo-sqlite` for races, aid stations, food items, logs.
- **Alarms.** `expo-notifications` with locally scheduled notifications.
- **Sun times.** `suncalc` or an equivalent offline library.
- **GPX parsing.** Any small GPX/XML parser. Do the elevation math in the calculation module.
- **Text-to-speech.** `expo-speech` (works offline with the system voices).
- **Location (optional).** `expo-location` with geofencing, only if auto-arrival is turned on.

### 5.2 Offline requirements

- Race mode makes zero network calls. Test it in airplane mode.
- Everything needed in race mode is stored on the device during setup.
- Syncing and export are explicit actions taken after the race.

### 5.3 Voice logging (phase 2)

- **First choice.** The phone's built-in speech recognition through `expo-speech-recognition`, with `requiresOnDeviceRecognition: true`, and `contextualStrings` set to the runner's food names to improve accuracy.
  - iOS: offline only works once the dictation language is downloaded on the device.
  - Android: check that the on-device speech model is installed.
  - The pre-race checklist must test this in airplane mode.
- **Backup.** If wind and heavy breathing ruin accuracy, bundle a small Whisper model with `whisper.rn` (the tiny model is about 75 MB) for consistent offline transcription on any phone.
- **Parsing.** No AI needed. A simple matcher picks out numbers ("two," "half," "a") and fuzzy-matches food names against the runner's food list.

### 5.4 Platform gotchas

- **iOS limits on queued notifications.** iOS caps how many local notifications one app can have scheduled at once (64 at the time of writing, so check). At 20-minute intervals across several types, that covers less than a day. The app has to refill the queue each time it opens, at least at every aid station.
- **Do Not Disturb and Focus modes** can silence alarms. Setup should walk the runner through allowing the app. (Truly critical alerts on iOS need a special Apple entitlement, so treat that as out of scope for now.)
- **Background limits.** Don't rely on the app running in the background. Scheduled notifications fire on their own. Do calculations when the app is opened.
- **Battery.** Manual "I'm here" taps should be the default so the phone can stay in airplane mode and low-power mode between aid stations.

### 5.5 Data model (draft)

- **Race**: name, start datetime, timezone, goal finish, settings
- **AidStation**: race_id, order, name, mile, lat, lon, elevation_ft, type, cutoff
- **Section**: from_station, to_station, miles, gain_ft, loss_ft, high_point_ft, effort_miles, goal_minutes
- **FoodItem**: name, calories, carbs_g, sodium_mg, fluid_ml, aliases (for voice)
- **Targets**: carbs_g_per_h, fluid_ml_per_h, sodium_mg_per_h, optional temperature bands
- **GearRule**: item, condition type (dark, temp_below, rain, dark_duration_over), threshold
- **StationLog**: station_id, arrived_at, departed_at, source (tap or geofence)
- **IntakeLog**: timestamp, food_item_id, quantity, source (alarm, button, voice), status (done, skipped)
- **AlarmConfig**: type, interval_min, enabled, vibration_pattern
- **Note**: timestamp, kind (feeling_bad, voice_unparsed), audio_path

### 5.6 Screens

1. **Races** list and **Race setup** (GPX import, aid station table, goal plan)
2. **My food** list and **Targets**
3. **Gear rules**
4. **Alarms**
5. **Pre-race checklist** (airplane-mode tests)
6. **Race mode** home: big "I'm here" / "Leaving" / "Sleeping" buttons, current section status, next alarm
7. **Aid Station Card**
8. **Quick log** (food buttons, voice button, "feeling bad")
9. **Post-race** export and review

---

## 6. Build phases

**Phase 0: calculation engine.** A pure TypeScript module that handles GPX to sections, effort-miles, pace prediction, supply calculation, darkness overlap and temperature adjustment. Full unit tests and a sample course fixture. Optionally, a small web page to try the Aid Station Card with fake arrival times.

**Phase 1: offline MVP app.** Race setup, food list, targets, manual arrival and departure, the Aid Station Card with text-to-speech, and periodic alarms with Done/Skip/Snooze. Fully offline. Test it on long training runs.

**Phase 2: logging and polish.** Quick-log buttons, voice logging, intake feeding back into the card, sleep mode, optional geofence arrival.

**Phase 3: after the race and beyond.** Export, matching against the Strava or Garmin track, AI analysis of intake against low points, learning the runner's own night factor and fade. Later, a native watch app (Garmin Connect IQ in Monkey C, or Apple Watch in Swift).

---

## 7. Open questions

- What's the best way to get aid station lists in? Manual entry for v1. Later, maybe import from race websites or a shared library of common races.
- Should the app learn stop-time patterns (how long the runner spends at aid stations or sleeping) to predict total elapsed time, not just moving time?
- How should it handle course changes, reroutes or a missing aid station mid-race?
- Is there a way to include water sources along a section for desert races?
- Monetization, if it goes beyond personal use: one-time purchase, subscription, or race partnerships.

---

## 8. Notes for the builder

- Imperial units by default (miles, feet, °F, oz/ml for fluid), with metric as an option.
- Write the calculation module first and test it thoroughly. It's the heart of the app and the easiest part to get subtly wrong.
- Always round supplies up, and always size them for the slow case.
- Every recommendation should be explainable in one short line, since the runner needs to trust it.
- Treat the runner's targets and thresholds as theirs to set. Show defaults, but don't present them as nutrition or medical advice.
