import { describe, expect, it } from 'vitest';
import { buildProfile, buildSections, gainLoss, haversineMiles, snapToTrack, sectionGeometry } from '../src/engine/course';
import { effortMiles } from '../src/engine/effort';
import { parseGpx } from '../src/engine/gpx';
import { buildGoalPlan } from '../src/engine/plan';
import { currentPace, cutoffStatus, planDelta, predictSection } from '../src/engine/predict';
import { darkIntervals, overlap, darkFraction } from '../src/engine/sun';
import { alarmDose, ceilUp, longestDryStretch, planSupplies, ratesForTemp, servingsForDose } from '../src/engine/supply';
import { estimateTemps, gearFor, tempAtHighPoint } from '../src/engine/gear';
import { newRace } from '../src/engine/defaults';
import { formatClock, formatDuration, tzOffsetMin, utcToZonedInput, zonedInputToUtc, crossesMidnight } from '../src/engine/time';
import { parseIntake, confirmationText } from '../src/engine/voice';
import { demoRace, importGpx } from '../src/engine/setup';
import { sampleGpx } from '../src/engine/sample';
import { buildCard, getPhase, completedSections, estimateCarrying, packedFromCard, sortedStations } from '../src/engine/race';
import { doseFor, nextDue } from '../src/engine/alarms';
import type { FoodItem, PredictionSettings, Race } from '../src/engine/types';

const MIN = 60_000;
const HOUR = 60 * MIN;
const pred: PredictionSettings = newRace().prediction;

const foods = (): FoodItem[] => [
  { id: 'gel', name: 'Gel', calories: 100, carbsG: 20, sodiumMg: 50, fluidMl: 0, carbShare: 1, sodiumSupplement: false, aliases: ['gu'], quickLog: true },
  { id: 'salt', name: 'Salt cap', calories: 0, carbsG: 0, sodiumMg: 200, fluidMl: 0, carbShare: 0, sodiumSupplement: true, aliases: ['salt'], quickLog: true },
];

describe('effort miles', () => {
  it('adds gain / 528 to miles', () => {
    expect(effortMiles(10, 528)).toBe(11);
    expect(effortMiles(13.1, 3200)).toBeCloseTo(13.1 + 3200 / 528, 6);
  });
  it('supports a configurable constant and optional descent', () => {
    expect(effortMiles(10, 1000, 0, { ftPerEffortMile: 1000, descentFtPerEffortMile: 0 })).toBe(11);
    expect(effortMiles(10, 0, 2000, { ftPerEffortMile: 528, descentFtPerEffortMile: 2000 })).toBe(11);
  });
});

describe('gpx + course', () => {
  const xml = `<?xml version="1.0"?><gpx><metadata><name>Test &amp; Co</name></metadata>
    <wpt lon="-112.0" lat="34.0"><name>Aid A</name></wpt>
    <trk><trkseg>
      <trkpt lat="34.0" lon="-112.0"><ele>1000</ele><time>2026-05-01T13:00:00Z</time></trkpt>
      <trkpt lat="34.01" lon="-112.0"><ele>1100</ele></trkpt>
      <trkpt lat="34.02" lon="-112.0"><ele>1050</ele></trkpt>
    </trkseg></trk></gpx>`;
  it('parses track points, elevation (m to ft), time, waypoints and name', () => {
    const g = parseGpx(xml);
    expect(g.name).toBe('Test & Co');
    expect(g.points).toHaveLength(3);
    expect(g.points[1].eleFt).toBeCloseTo(1100 * 3.28084, 3);
    expect(g.points[0].time).toBe(Date.UTC(2026, 4, 1, 13));
    expect(g.waypoints[0]).toMatchObject({ name: 'Aid A', lat: 34, lon: -112 });
  });
  it('rejects non-GPX input', () => {
    expect(() => parseGpx('<kml></kml>')).toThrow();
  });
  it('computes distance with haversine', () => {
    // 0.01 deg latitude ~ 0.691 mi
    expect(haversineMiles({ lat: 34, lon: -112 }, { lat: 34.01, lon: -112 })).toBeCloseTo(0.691, 2);
  });
  it('filters elevation noise with hysteresis', () => {
    expect(gainLoss([100, 105, 98, 104, 100], 10)).toEqual({ gain: 0, loss: 0 });
    expect(gainLoss([100, 200, 150, 300], 10)).toEqual({ gain: 250, loss: 50 });
  });
  it('splits the sample course into sections with sensible totals', () => {
    const race = demoRace(Date.UTC(2026, 4, 2, 13));
    expect(race.sections).toHaveLength(race.stations.length - 1);
    const total = race.sections.reduce((a, s) => a + s.miles, 0);
    expect(total).toBeCloseTo(100.4, 1);
    const gain = race.sections.reduce((a, s) => a + s.gainFt, 0);
    const loss = race.sections.reduce((a, s) => a + s.lossFt, 0);
    expect(gain).toBeGreaterThan(8000);
    expect(Math.abs(gain - loss)).toBeLessThan(600); // loop course
    for (const s of race.sections) expect(s.highPointFt).toBeGreaterThanOrEqual(s.lowPointFt!);
    // every station got coordinates and elevation from the track
    for (const st of race.stations) {
      expect(st.lat).toBeDefined();
      expect(st.elevationFt).toBeDefined();
    }
  });
  it('creates stations from GPX waypoints in course order', () => {
    const { race, stationsCreated } = importGpx(newRace(), sampleGpx());
    expect(stationsCreated).toBe(11);
    const st = sortedStations(race);
    expect(st[0].type).toBe('start');
    expect(st[st.length - 1].type).toBe('finish');
    // a loop: the finish waypoint sits on the start, but snapping forward puts it at the end
    expect(st[st.length - 1].mile).toBeGreaterThan(95);
    expect(st[3].mile).toBeGreaterThan(25);
  });
  it('snaps forward on out-and-back courses', () => {
    const pts = [0, 0.01, 0.02, 0.01, 0].map((d) => ({ lat: 34 + d, lon: -112 }));
    const prof = buildProfile(pts);
    expect(snapToTrack(prof, { lat: 34.01, lon: -112 }, 0).mile).toBeCloseTo(0.69, 1);
    expect(snapToTrack(prof, { lat: 34.01, lon: -112 }, 1).mile).toBeCloseTo(2.07, 1);
  });
  it('scales official mile markers onto the GPX distance', () => {
    const pts = Array.from({ length: 101 }, (_, i) => ({ lat: 34 + i * 0.001, lon: -112, eleFt: i < 50 ? i * 20 : (100 - i) * 20 }));
    const prof = buildProfile(pts);
    const g = sectionGeometry(prof, prof.totalMiles / 10, 0, 5);
    expect(g.highPointFt).toBeGreaterThanOrEqual(980);
    expect(g.gainFt).toBeGreaterThan(900);
    const secs = buildSections(prof, [
      { id: 'a', name: 'A', mile: 0, type: 'start' },
      { id: 'b', name: 'B', mile: 10, type: 'finish' },
    ]);
    expect(secs[0].miles).toBe(10);
    expect(secs[0].lossFt).toBeGreaterThan(900);
  });
});

describe('goal plan', () => {
  const stations = [
    { id: 'a', name: 'A', mile: 0, type: 'start' as const },
    { id: 'b', name: 'B', mile: 10, type: 'full' as const },
    { id: 'c', name: 'C', mile: 20, type: 'finish' as const },
  ];
  const sections = [
    { fromId: 'a', toId: 'b', miles: 10, gainFt: 0, lossFt: 0 },
    { fromId: 'b', toId: 'c', miles: 10, gainFt: 5280, lossFt: 0 },
  ];
  const plan = { ...newRace().plan, goalFinishMin: 310 };
  it('spreads moving time by effort and accounts for stops', () => {
    const g = buildGoalPlan(0, stations, sections, plan, pred);
    // stops: B full = 10 min. Moving 300 split 10:20 effort-miles
    expect(g.sections[0].goalMovingMin).toBeCloseTo(100, 6);
    expect(g.sections[1].goalMovingMin).toBeCloseTo(200, 6);
    expect(g.stations[1].plannedArrival).toBe(100 * MIN);
    expect(g.stations[2].plannedArrival).toBe(310 * MIN);
    expect(g.sections[0].goalPace).toBeCloseTo(10, 6);
  });
  it('respects manual section goals', () => {
    const g = buildGoalPlan(0, stations, [{ ...sections[0], goalMinutesOverride: 150 }, sections[1]], plan, pred);
    expect(g.sections[0].goalMovingMin).toBe(150);
    expect(g.sections[1].goalMovingMin).toBeCloseTo(150, 6);
  });
  it('applies a fade so later sections are slower per effort-mile', () => {
    const flat = [
      { fromId: 'a', toId: 'b', miles: 10, gainFt: 0, lossFt: 0 },
      { fromId: 'b', toId: 'c', miles: 10, gainFt: 0, lossFt: 0 },
    ];
    const g = buildGoalPlan(0, stations, flat, { ...plan, fadePct: 0.5 }, pred);
    expect(g.sections[1].goalPace).toBeGreaterThan(g.sections[0].goalPace);
    expect(g.totalMovingMin).toBeCloseTo(300, 6);
  });
  it('falls back to a default pace with no goal', () => {
    const g = buildGoalPlan(0, stations, sections, { ...plan, goalFinishMin: undefined }, pred);
    expect(g.hasGoal).toBe(false);
    expect(g.sections[0].goalPace).toBe(15);
  });
});

describe('pace prediction', () => {
  it('uses goal pace when nothing is completed', () => {
    expect(currentPace([], 12, pred)).toMatchObject({ pace: 12, actualWeight: 0 });
  });
  it('blends 0.5/0.3/0.2 with most recent first', () => {
    const done = [
      { effortMiles: 10, movingMin: 100 }, // 10
      { effortMiles: 10, movingMin: 120 }, // 12
      { effortMiles: 10, movingMin: 150 }, // 15 (last)
    ];
    const p = currentPace(done, 99, pred);
    expect(p.actualPace).toBeCloseTo(0.5 * 15 + 0.3 * 12 + 0.2 * 10, 6);
    expect(p.actualWeight).toBe(1);
    expect(p.pace).toBeCloseTo(p.actualPace!, 6);
  });
  it('blends toward the goal early in the race', () => {
    const p = currentPace([{ effortMiles: 10, movingMin: 150 }], 12, pred);
    expect(p.actualWeight).toBeCloseTo(1 / 3, 6);
    expect(p.pace).toBeCloseTo(15 / 3 + 12 * (2 / 3), 6);
  });
  it('produces fast/likely/slow with configurable multipliers', () => {
    const p = predictSection(10, 0, { pace: 15, actualWeight: 1, sectionsUsed: 3 }, [], pred);
    expect(p.likelyMin).toBe(150);
    expect(p.fastMin).toBeCloseTo(135, 6);
    expect(p.slowMin).toBeCloseTo(180, 6);
    expect(p.slowArrival).toBe(180 * MIN);
  });
  it('applies the night factor to the dark part of the section', () => {
    const allDark = predictSection(10, 0, { pace: 15, actualWeight: 1, sectionsUsed: 3 }, [[-HOUR, 100 * HOUR]], pred);
    expect(allDark.likelyMin).toBeCloseTo(150 * 1.05, 6);
    const halfDark = predictSection(10, 0, { pace: 12, actualWeight: 1, sectionsUsed: 3 }, [[60 * MIN, 100 * HOUR]], pred);
    expect(halfDark.darkFraction).toBeGreaterThan(0.4);
    expect(halfDark.darkFraction).toBeLessThan(0.6);
  });
  it('reports plan delta and cutoff margin from the slow arrival', () => {
    expect(planDelta(50 * MIN, 0)).toBe(50);
    expect(cutoffStatus(undefined, 0, 60).level).toBe('none');
    expect(cutoffStatus(5 * HOUR, 1 * HOUR, 60)).toEqual({ marginMin: 240, level: 'ok' });
    expect(cutoffStatus(5 * HOUR, 4.5 * HOUR, 60).level).toBe('warn');
    expect(cutoffStatus(5 * HOUR, 6 * HOUR, 60).level).toBe('miss');
  });
});

describe('sun and darkness', () => {
  // Phoenix, early May. Sunset about 7:15pm MST (02:15Z), sunrise about 5:35am (12:35Z).
  const lat = 33.45, lon = -112.07;
  const day = Date.UTC(2026, 4, 2, 19); // noon MST
  it('finds the night interval', () => {
    const iv = darkIntervals(lat, lon, day, day + 24 * HOUR);
    expect(iv.length).toBeGreaterThanOrEqual(1);
    const night = iv.find((i) => i[0] > day)!;
    const sunsetMst = new Date(night[0] - 7 * HOUR);
    expect(sunsetMst.getUTCHours()).toBe(19);
    const len = (night[1] - night[0]) / HOUR;
    expect(len).toBeGreaterThan(9.5);
    expect(len).toBeLessThan(11.5);
  });
  it('civil twilight shortens the night', () => {
    const a = darkIntervals(lat, lon, day, day + 24 * HOUR, 'sunset').find((i) => i[0] > day)!;
    const b = darkIntervals(lat, lon, day, day + 24 * HOUR, 'civil').find((i) => i[0] > day)!;
    expect(b[0]).toBeGreaterThan(a[0]);
    expect(b[1]).toBeLessThan(a[1]);
  });
  it('computes overlap and fraction', () => {
    const o = overlap([0, 10], [[2, 4], [8, 20]]);
    expect(o.darkMs).toBe(4);
    expect(o.firstDark).toBe(2);
    expect(o.endsDark).toBe(true);
    expect(o.startsDark).toBe(false);
    expect(darkFraction([0, 10], [[-5, 5]])).toBe(0.5);
    expect(overlap([0, 10], [[-5, 3]])).toMatchObject({ startsDark: true, darkEndsAt: 3 });
  });
});

describe('supplies', () => {
  const targets = { carbsGPerH: 80, fluidMlPerH: 500, sodiumMgPerH: 400, bands: [{ aboveF: 80, fluidMlPerH: 750 }] };
  const capacity = { fluidMl: 2000, foodServingsSoftLimit: 20, description: '' };
  it('picks the temperature band', () => {
    expect(ratesForTemp(targets, 70).fluidMlPerH).toBe(500);
    expect(ratesForTemp(targets, 85)).toMatchObject({ fluidMlPerH: 750, carbsGPerH: 80, bandAboveF: 80 });
    expect(ratesForTemp(targets, undefined).fluidMlPerH).toBe(500);
  });
  it('sizes for the slow case and rounds up', () => {
    // 3h slow: 240 g carbs -> 12 gels; sodium 1200 - 600 from gels = 600 -> 3 caps; 1500 ml water
    const p = planSupplies({ targets, slowMin: 180, sectionMiles: 12, foods: foods(), carrying: { items: {}, waterMl: 0 }, capacity });
    expect(p.take.find((t) => t.foodId === 'gel')!.servings).toBe(12);
    expect(p.take.find((t) => t.foodId === 'salt')!.servings).toBe(3);
    expect(p.water.waterMl).toBe(1500);
    expect(p.water.fillEverything).toBe(false);
    // 3h10 -> 253.3 g -> 13 gels (rounded up)
    const q = planSupplies({ targets, slowMin: 190, sectionMiles: 12, foods: foods(), carrying: { items: {}, waterMl: 0 }, capacity });
    expect(q.take.find((t) => t.foodId === 'gel')!.servings).toBe(13);
  });
  it('subtracts what is still in the pack', () => {
    const p = planSupplies({ targets, slowMin: 180, sectionMiles: 12, foods: foods(), carrying: { items: { gel: 2 }, waterMl: 0 }, capacity });
    const gel = p.take.find((t) => t.foodId === 'gel')!;
    expect(gel.servings).toBe(10);
    expect(gel.alreadyHave).toBe(2);
  });
  it('says plainly when fluid capacity is short', () => {
    const p = planSupplies({ targets, slowMin: 300, sectionMiles: 15, foods: foods(), carrying: { items: {}, waterMl: 0 }, capacity });
    expect(p.water.fillEverything).toBe(true);
    expect(p.water.waterMl).toBe(2000);
    expect(p.water.shortMl).toBe(500);
    expect(p.water.rationAfterHours).toBe(4);
    expect(p.water.reason).toBe('Fill everything. This is 0.5 L short of the slow case. Ration after hour 4.');
  });
  it('only carries fluid for the longest dry stretch', () => {
    expect(longestDryStretch(12, [4, 10])).toBe(6);
    const p = planSupplies({ targets, slowMin: 240, sectionMiles: 12, waterSourcesMi: [6], foods: foods(), carrying: { items: {}, waterMl: 0 }, capacity });
    expect(p.water.waterMl).toBe(1000);
    expect(p.water.reason).toMatch(/longest dry stretch is 6 mi/);
  });
  it('counts drink mix fluid, carbs and sodium', () => {
    const f = [...foods(), { id: 'tw', name: 'Tailwind', calories: 200, carbsG: 50, sodiumMg: 600, fluidMl: 500, carbShare: 1, sodiumSupplement: false, aliases: [], quickLog: false }];
    const p = planSupplies({ targets, slowMin: 120, sectionMiles: 8, foods: f, carrying: { items: {}, waterMl: 0 }, capacity });
    // 160 g carbs: 80 each -> 4 gels, 2 Tailwind
    expect(p.take.find((t) => t.foodId === 'gel')!.servings).toBe(4);
    expect(p.take.find((t) => t.foodId === 'tw')!.servings).toBe(2);
    // sodium 800 - (200 + 1200) <= 0 -> no salt caps
    expect(p.take.find((t) => t.foodId === 'salt')).toBeUndefined();
    // fluid 1000 - 1000 in mix = 0 water
    expect(p.water.waterMl).toBe(0);
  });
  it('computes alarm doses', () => {
    expect(alarmDose(80, 30)).toBe(40);
    expect(servingsForDose(40, 20)).toBe(2);
    expect(servingsForDose(40, 22)).toBe(2);
    expect(servingsForDose(10, 22)).toBe(0.5);
    expect(ceilUp(2.0000000001)).toBe(2);
  });
});

describe('gear', () => {
  const s = newRace().gear;
  const fmt = (t: number) => `${t / HOUR}h`;
  it('adjusts temperature for the high point', () => {
    expect(tempAtHighPoint(50, 5000, 7000)).toBe(43);
    expect(tempAtHighPoint(50, 5000, 4000)).toBe(50);
  });
  it('calls headlamp + spare battery for long dark sections', () => {
    const g = gearFor({ window: [0, 5 * HOUR], darkness: [[2 * HOUR, 20 * HOUR]], temps: { hasForecast: false }, settings: s, formatTime: fmt, crossesMidnight: false });
    expect(g[0]).toEqual({ item: 'Headlamp + spare battery', reason: 'dark from 2h, about 3 hours of your 5 hours' });
    expect(g.find((x) => x.item === 'Jacket')?.uncertain).toBe(true);
  });
  it('calls only a headlamp for a short dark section', () => {
    const g = gearFor({ window: [0, 5 * HOUR], darkness: [[4 * HOUR, 20 * HOUR]], temps: { hasForecast: false }, settings: s, formatTime: fmt, crossesMidnight: false });
    expect(g[0].item).toBe('Headlamp');
  });
  it('says headlamp only for the first few minutes when dawn is near', () => {
    const g = gearFor({ window: [0, 5 * HOUR], darkness: [[-8 * HOUR, 40 * MIN]], temps: { hasForecast: false }, settings: s, formatTime: fmt, crossesMidnight: false });
    expect(g[0].item).toBe('Headlamp');
    expect(g[0].reason).toMatch(/only for the first 40 min/);
    expect(g.some((x) => x.item.startsWith('Sunglasses'))).toBe(true);
  });
  it('uses forecast temps and rain', () => {
    const temps = estimateTemps({
      forecast: [
        { time: 0, tempF: 50, precipProb: 10 },
        { time: HOUR, tempF: 44, precipProb: 60 },
        { time: 10 * HOUR, tempF: 20, precipProb: 0 },
      ],
      window: [0, 3 * HOUR],
      stationFt: 5000,
      highPointFt: 7000,
      lapsePer1000: 3.5,
    });
    expect(temps.lowF).toBe(37);
    const g = gearFor({ window: [0, 3 * HOUR], darkness: [], temps, settings: s, formatTime: fmt, crossesMidnight: false });
    expect(g.map((x) => x.item)).toEqual(['Jacket', 'Rain shell']);
    const cold = gearFor({ window: [0, 3 * HOUR], darkness: [], temps: { ...temps, lowF: 30 }, settings: s, formatTime: fmt, crossesMidnight: false });
    expect(cold.map((x) => x.item)).toContain('Gloves + hat');
  });
  it('supports custom rules', () => {
    const g = gearFor({
      window: [0, 5 * HOUR],
      darkness: [[0, 5 * HOUR]],
      temps: { hasForecast: false },
      settings: { ...s, custom: [{ id: '1', item: 'Reflective vest', condition: 'dark', enabled: true }, { id: '2', item: 'Poles', condition: 'always', enabled: true }] },
      formatTime: fmt,
      crossesMidnight: false,
    });
    expect(g.map((x) => x.item)).toEqual(expect.arrayContaining(['Reflective vest', 'Poles']));
  });
});

describe('time helpers', () => {
  it('handles time zones and formatting', () => {
    const t = Date.UTC(2026, 4, 2, 6, 40); // 11:40pm MST on May 1
    expect(tzOffsetMin(t, 'America/Phoenix')).toBe(-420);
    expect(formatClock(t, 'America/Phoenix')).toBe('11:40pm');
    expect(utcToZonedInput(t, 'America/Phoenix')).toBe('2026-05-01T23:40');
    expect(zonedInputToUtc('2026-05-01T23:40', 'America/Phoenix')).toBe(t);
    expect(zonedInputToUtc('2026-07-01T12:00', 'America/Denver')).toBe(Date.UTC(2026, 6, 1, 18));
    expect(formatDuration(250)).toBe('4h10');
    expect(formatDuration(300)).toBe('5h00');
    expect(formatDuration(45)).toBe('45 min');
    expect(crossesMidnight(Date.UTC(2026, 4, 2, 4), Date.UTC(2026, 4, 2, 8), 'America/Phoenix')).toBe(true);
  });
});

describe('voice parsing', () => {
  const f: FoodItem[] = [...foods(), { id: 'tw', name: 'Tailwind', calories: 200, carbsG: 50, sodiumMg: 600, fluidMl: 500, carbShare: 1, sodiumSupplement: false, aliases: ['tail wind'], quickLog: false }];
  it('parses "two gels and a Tailwind"', () => {
    const p = parseIntake('two gels and a Tailwind', f);
    expect(p.items).toEqual([
      { foodId: 'gel', name: 'Gel', quantity: 2 },
      { foodId: 'tw', name: 'Tailwind', quantity: 1 },
    ]);
    expect(confirmationText(p, f)).toBe('Logged 2 Gels and Tailwind, 400 calories.');
  });
  it('handles digits, half, aliases and water', () => {
    const p = parseIntake('1 gu, half a salt cap, 500 ml water', f);
    expect(p.items).toEqual([
      { foodId: 'gel', name: 'Gel', quantity: 1 },
      { foodId: 'salt', name: 'Salt cap', quantity: 0.5 },
    ]);
    expect(p.waterMl).toBe(500);
  });
  it('keeps what it cannot parse', () => {
    const p = parseIntake('a cheese quesadilla', f);
    expect(p.items).toHaveLength(0);
    expect(p.unparsed).toEqual(['a cheese quesadilla']);
  });
});

describe('race mode and the Aid Station Card', () => {
  const start = Date.UTC(2026, 4, 2, 13); // 6am MST
  const fresh = (): Race => {
    const r = demoRace(start);
    r.forecasts = [];
    return r;
  };
  it('derives the phase from station logs', () => {
    const r = fresh();
    const st = sortedStations(r);
    expect(getPhase(r).kind).toBe('not_started');
    r.stationLogs.push({ stationId: st[0].id, arrivedAt: start, departedAt: start, source: 'tap' });
    expect(getPhase(r)).toMatchObject({ kind: 'moving', fromIndex: 0 });
    r.stationLogs.push({ stationId: st[1].id, arrivedAt: start + 2 * HOUR, source: 'tap' });
    expect(getPhase(r)).toMatchObject({ kind: 'at_station', index: 1 });
    r.stationLogs[1].sleeps = [{ start: start + 2.1 * HOUR }];
    expect(getPhase(r).kind).toBe('sleeping');
    r.stationLogs[1].sleeps = [{ start: start + 2.1 * HOUR, end: start + 2.2 * HOUR }];
    r.stationLogs[1].departedAt = start + 2.3 * HOUR;
    expect(completedSections(r)).toHaveLength(1);
    expect(completedSections(r)[0].movingMin).toBe(120);
  });

  it('builds a card for the start with plan pace', () => {
    const r = fresh();
    const card = buildCard(r, 0, start)!;
    expect(card.next.name).toBe('Coyote Wash');
    expect(card.prediction.pace.actualWeight).toBe(0);
    expect(card.prediction.slowMin).toBeCloseTo(card.prediction.likelyMin * 1.2, 6);
    expect(card.take.some((t) => t.key === 'water')).toBe(true);
    expect(card.speech).toMatch(/^Next: Coyote Wash\./);
    expect(card.why.length).toBeGreaterThan(3);
    // 6am start in May: no darkness in the first section
    expect(card.gearLines.some((g) => g.text.startsWith('Headlamp'))).toBe(false);
  });

  it('reports behind plan and cutoff margin, and calls a headlamp for night', () => {
    const r = fresh();
    const st = sortedStations(r);
    const plan = buildGoalPlan(r.start, st, r.sections, r.plan, r.prediction);
    // Arrive at Hawk Ridge (index 6) 50 min behind plan
    const idx = 6;
    const arrive = plan.stations[idx].plannedArrival + 50 * MIN;
    const card = buildCard(r, idx, arrive + 10 * MIN, arrive)!;
    expect(card.deltaMin).toBeCloseTo(50, 6);
    expect(card.status[0]).toBe('50 min behind plan.');
    // at ~6pm+ the next section runs into the night
    const local = new Date(arrive - 7 * HOUR).getUTCHours();
    if (local >= 17 || local < 5) expect(card.gearLines[0].text.startsWith('Headlamp')).toBe(true);
  });

  it('warns when the slow case misses a cutoff', () => {
    const r = fresh();
    const st = sortedStations(r);
    // Leave Mesquite Spring (index 3) 16h in: Lone Pine cutoff is 17h
    const card = buildCard(r, 3, start + 16 * HOUR, start + 15.9 * HOUR)!;
    expect(card.statusLevel).toBe('miss');
    expect(card.status.join(' ')).toMatch(/MISSES the cutoff/);
    expect(st[4].cutoff).toBe(start + 17 * HOUR);
  });

  it('skipped gels stay in the pack and reduce the next take', () => {
    const r = fresh();
    const st = sortedStations(r);
    const gel = r.foods.find((f) => f.name === 'Gel')!;
    const first = buildCard(r, 0, start)!;
    const packed = packedFromCard(first, { items: {}, waterMl: 0 })!;
    r.stationLogs.push({ stationId: st[0].id, arrivedAt: start, departedAt: start, source: 'tap', packed });
    r.intake.push({ id: 'x', time: start + HOUR, foodItemId: gel.id, quantity: 2, source: 'alarm', status: 'skipped', alarmKind: 'carbs' });
    r.stationLogs.push({ stationId: st[1].id, arrivedAt: start + 2.5 * HOUR, source: 'tap' });
    expect(estimateCarrying(r, 1).items[gel.id]).toBe(2);
    const withSkip = buildCard(r, 1, start + 2.6 * HOUR, start + 2.5 * HOUR)!;
    const noSkip = buildCard({ ...r, intake: [] }, 1, start + 2.6 * HOUR, start + 2.5 * HOUR)!;
    const g1 = withSkip.supplies.take.find((t) => t.foodId === gel.id)!.servings;
    const g0 = noSkip.supplies.take.find((t) => t.foodId === gel.id)!.servings;
    expect(g0 - g1).toBe(2);
  });

  it('uses actual pace once sections are completed', () => {
    const r = fresh();
    const st = sortedStations(r);
    r.stationLogs.push({ stationId: st[0].id, arrivedAt: start, departedAt: start, source: 'tap' });
    r.stationLogs.push({ stationId: st[1].id, arrivedAt: start + 3 * HOUR, departedAt: start + 3.1 * HOUR, source: 'tap' });
    r.stationLogs.push({ stationId: st[2].id, arrivedAt: start + 7 * HOUR, departedAt: start + 7.2 * HOUR, source: 'tap' });
    r.stationLogs.push({ stationId: st[3].id, arrivedAt: start + 10.5 * HOUR, source: 'tap' });
    const card = buildCard(r, 3, start + 10.7 * HOUR, start + 10.5 * HOUR)!;
    expect(card.prediction.pace.sectionsUsed).toBe(3);
    expect(card.prediction.pace.actualWeight).toBe(1);
  });

  it('computes alarm doses from targets', () => {
    const r = fresh();
    r.targets.carbsGPerH = 80;
    const gel = r.foods.find((f) => f.name === 'Gel')!;
    gel.carbsG = 20;
    const d = doseFor(r, 'carbs');
    expect(d.text).toBe('Take 40g: 2 Gels');
    expect(doseFor(r, 'carbs', 20).servings).toBe(3);
    expect(doseFor(r, 'fluid').text).toMatch(/^Drink 200 ml/);
    expect(doseFor(r, 'sodium').text).toMatch(/Salt cap/);
  });

  it('schedules alarms from the departure time', () => {
    expect(nextDue(0, 30, undefined, 0)).toBe(30 * MIN);
    expect(nextDue(0, 30, 35 * MIN, 36 * MIN)).toBe(65 * MIN);
    // phone closed for 5 hours: don't replay old alarms
    expect(nextDue(0, 30, undefined, 5 * HOUR)).toBe(5 * HOUR);
  });
});

describe('plan anchoring', () => {
  it('compares against the actual start, not the scheduled one', () => {
    const start = Date.UTC(2026, 4, 2, 13);
    const r = demoRace(start);
    const st = sortedStations(r);
    const actual = start - 3 * 24 * HOUR;
    r.stationLogs.push({ stationId: st[0].id, arrivedAt: actual, departedAt: actual, source: 'tap' });
    const card = buildCard(r, 1, actual + 2 * HOUR + 10 * MIN, actual + 2 * HOUR)!;
    expect(Math.abs(card.deltaMin!)).toBeLessThan(60);
  });
});

describe('long runs for practice', () => {
  const start = Date.UTC(2026, 4, 2, 13);
  it('plans a timed run with refill stops and sizes supplies per stop', async () => {
    const { createLongRun } = await import('../src/engine/longrun');
    const r = createLongRun({ start, durationMin: 240, refillEveryMin: 120, timezone: 'America/Phoenix' });
    expect(r.kind).toBe('long_run');
    expect(r.stations.map((s) => s.name)).toEqual(['Start', 'Refill 1', 'Finish']);
    const card = buildCard(r, 0, start)!;
    expect(card.prediction.likelyMin).toBeCloseTo(120, 6);
    expect(card.headline).toBe('Refill 1, planned 2h00');
    // 70 g/h × 2h × 1.2 slow = 168 g of carbs
    expect(card.supplies.needed.carbsG).toBeCloseTo(168, 6);
    expect(card.take.find((t) => t.key === 'water')?.reason).toMatch(/until your next refill/);
  });
  it('uses distance and climb when given', async () => {
    const { createLongRun } = await import('../src/engine/longrun');
    const r = createLongRun({ start, durationMin: 180, distanceMi: 18, gainFt: 3000 });
    expect(r.sections).toHaveLength(1);
    expect(r.sections[0].miles).toBe(18);
    expect(buildCard(r, 0, start)!.prediction.likelyMin).toBeCloseTo(180, 6);
  });
  it('copies food, targets and alarms from a template', async () => {
    const { createLongRun } = await import('../src/engine/longrun');
    const t = newRace();
    t.targets.carbsGPerH = 95;
    t.foods = t.foods.slice(0, 1);
    const r = createLongRun({ start, durationMin: 120, template: t });
    expect(r.targets.carbsGPerH).toBe(95);
    expect(r.foods).toHaveLength(1);
    r.foods[0].name = 'changed';
    expect(t.foods[0].name).not.toBe('changed');
  });
  it('compares actual time against the plan on timed runs', async () => {
    const { createLongRun } = await import('../src/engine/longrun');
    const r = createLongRun({ start, durationMin: 360, refillEveryMin: 120 });
    const st = sortedStations(r);
    r.stationLogs.push({ stationId: st[0].id, arrivedAt: start, departedAt: start, source: 'tap' });
    // first 2h block took 2h30 (25% slower)
    r.stationLogs.push({ stationId: st[1].id, arrivedAt: start + 150 * MIN, source: 'tap' });
    const card = buildCard(r, 1, start + 155 * MIN, start + 150 * MIN)!;
    // one completed section: 1/3 actual (150) + 2/3 plan (120) = 130
    expect(card.prediction.likelyMin).toBeCloseTo(130, 6);
  });
});

describe('fueling summary', () => {
  it('compares whole-run intake per hour with targets, including a run ended early', async () => {
    const { createLongRun } = await import('../src/engine/longrun');
    const start = Date.UTC(2026, 4, 2, 13);
    const r = createLongRun({ start, durationMin: 240, refillEveryMin: 120 });
    r.targets = { carbsGPerH: 80, fluidMlPerH: 500, sodiumMgPerH: 400, bands: [] };
    const st = sortedStations(r);
    r.stationLogs.push({ stationId: st[0].id, arrivedAt: start, departedAt: start, source: 'tap' });
    r.stationLogs.push({ stationId: st[1].id, arrivedAt: start + 2 * HOUR, departedAt: start + 2 * HOUR + 10 * MIN, source: 'tap' });
    // ended early at 3h10 total, so 3h moving
    r.stationLogs.push({ stationId: st[2].id, arrivedAt: start + 3 * HOUR + 10 * MIN, source: 'tap' });
    r.intake.push(
      { id: '1', time: start + 30 * MIN, quantity: 2, source: 'alarm', status: 'done', alarmKind: 'carbs', carbsG: 120 },
      { id: '2', time: start + 60 * MIN, quantity: 2, source: 'alarm', status: 'skipped', alarmKind: 'carbs', carbsG: 120 },
      { id: '3', time: start + 90 * MIN, quantity: 1, source: 'alarm', status: 'done', alarmKind: 'fluid', fluidMl: 900 },
    );
    const s = (await import('../src/engine/race')).fuelingSummary(r, start + 10 * HOUR)!;
    expect(s.movingHours).toBeCloseTo(3, 6);
    expect(s.stopMin).toBeCloseTo(10, 6);
    expect(s.perHour.carbsG).toBeCloseTo(40, 6);
    expect(s.perHour.fluidMl).toBeCloseTo(300, 6);
    expect(s.target.carbsG).toBe(80);
    expect(s.alarms.find((a) => a.kind === 'carbs')).toEqual({ kind: 'carbs', done: 1, skipped: 1 });
  });
});

describe('forgotten races', () => {
  it('a race untouched for 8 hours is stale, and a tap makes it live again', async () => {
    const { isStale } = await import('../src/engine/race');
    const start = Date.UTC(2026, 4, 2, 13);
    const r = demoRace(start);
    const st = sortedStations(r);
    expect(isStale(r, start + 100 * HOUR)).toBe(false); // not started
    r.stationLogs.push({ stationId: st[0].id, arrivedAt: start, departedAt: start, source: 'tap' });
    expect(isStale(r, start + 7 * HOUR)).toBe(false);
    expect(isStale(r, start + 9 * HOUR)).toBe(true);
    r.intake.push({ id: 'a', time: start + 8 * HOUR, quantity: 1, source: 'alarm', status: 'done', alarmKind: 'fluid', fluidMl: 200 });
    expect(isStale(r, start + 9 * HOUR)).toBe(false);
    r.resumedAt = start + 20 * HOUR;
    expect(isStale(r, start + 21 * HOUR)).toBe(false);
  });
  it('a sleep with a wake-up alarm still ahead is not stale', async () => {
    const { isStale } = await import('../src/engine/race');
    const start = Date.UTC(2026, 4, 2, 13);
    const r = demoRace(start);
    const st = sortedStations(r);
    r.stationLogs.push({ stationId: st[0].id, arrivedAt: start, departedAt: start, source: 'tap' });
    r.stationLogs.push({ stationId: st[1].id, arrivedAt: start + HOUR, source: 'tap', sleeps: [{ start: start + HOUR }] });
    r.wakeAt = start + 10 * HOUR;
    expect(isStale(r, start + 9.5 * HOUR)).toBe(false);
    expect(isStale(r, start + 30 * HOUR)).toBe(true);
  });
});
