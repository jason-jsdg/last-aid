import { describe, expect, it } from 'vitest';
import { adjustedRates, conditionAdjustments, DEFAULT_CONDITIONS, type SectionConditions } from '../src/engine/conditions';
import { newRace } from '../src/engine/defaults';
import { cumulativeMinutes, DEFAULT_K, fitPaceModel, paceToPoint } from '../src/engine/pacing';
import { buildGoalPlan } from '../src/engine/plan';
import { buildCard, sortedStations } from '../src/engine/race';
import { demoRace } from '../src/engine/setup';
import { doseFor } from '../src/engine/alarms';

const cfg = { ftPerEffortMile: 528, descentFtPerEffortMile: 0 };
const flat = (miles: number, minutes: number) => ({ miles, minutes });

describe('pace model', () => {
  it('fits the slowdown from two results', () => {
    // 50K in 5:00 and 100 mi in 24:00
    const m = fitPaceModel([flat(31.07, 300), flat(100, 1440)], cfg)!;
    expect(m.source).toBe('fitted');
    expect(m.k).toBeCloseTo(Math.log(1440 / 300) / Math.log(100 / 31.07), 3);
    expect(cumulativeMinutes(m, 100)).toBeCloseTo(1440, 0);
    expect(cumulativeMinutes(m, 31.07)).toBeCloseTo(300, 0);
  });
  it('uses a standard ultra slowdown with one result', () => {
    const m = fitPaceModel([flat(50, 600)], cfg)!;
    expect(m.k).toBe(DEFAULT_K);
    expect(cumulativeMinutes(m, 50)).toBeCloseTo(600, 6);
    expect(cumulativeMinutes(m, 100)).toBeGreaterThan(1200); // slower than double
  });
  it('keeps the slowdown in a sane range', () => {
    const m = fitPaceModel([flat(31, 300), flat(32, 600)], cfg)!;
    expect(m.k).toBeLessThanOrEqual(1.45);
  });
  it('counts climbing in past results', () => {
    const hilly = fitPaceModel([{ miles: 50, minutes: 720, gainFt: 10000 }], cfg)!;
    const flatOne = fitPaceModel([flat(50, 720)], cfg)!;
    // the same time on a hilly course means a faster runner on flat ground
    expect(cumulativeMinutes(hilly, 50)).toBeLessThan(cumulativeMinutes(flatOne, 50));
  });
  it('turns paces at distances into points', () => {
    expect(paceToPoint(100, 13.5)).toEqual({ miles: 100, minutes: 1350, label: undefined });
  });
});

describe('plan from pacing input', () => {
  const race = () => demoRace(Date.UTC(2026, 4, 2, 13));
  it('predicts the finish from past results, with later sections slower per effort-mile', () => {
    const r = race();
    r.plan.goalFinishMin = undefined;
    r.plan.pacing = { mode: 'results', points: [flat(31.07, 330), flat(100, 1560)] };
    const p = buildGoalPlan(r.start, sortedStations(r), r.sections, r.plan, r.prediction);
    expect(p.hasGoal).toBe(true);
    expect(p.sections[p.sections.length - 1].goalPace).toBeGreaterThan(p.sections[0].goalPace);
    const finishH = (p.totalMovingMin + p.totalStopMin) / 60;
    expect(finishH).toBeGreaterThan(24);
    expect(finishH).toBeLessThan(40);
  });
  it('a goal time keeps the runner’s slowdown but hits the goal exactly', () => {
    const r = race();
    r.plan.goalFinishMin = 30 * 60;
    r.plan.pacing = { mode: 'goal', points: [flat(31.07, 330), flat(100, 1560)] };
    const p = buildGoalPlan(r.start, sortedStations(r), r.sections, r.plan, r.prediction);
    expect(p.totalMovingMin + p.totalStopMin).toBeCloseTo(30 * 60, 3);
    expect(p.sections[p.sections.length - 1].goalPace).toBeGreaterThan(p.sections[0].goalPace);
  });
});

describe('condition adjustments', () => {
  const base: SectionConditions = { darkFraction: 0, gainPerMile: 100, hasForecast: true, dayHighF: 60, lowF: 55, cloudPct: 80, humidity: 40 };
  const targets = { carbsGPerH: 70, fluidMlPerH: 600, sodiumMgPerH: 500, bands: [] };
  it('normal conditions change nothing', () => {
    expect(conditionAdjustments(base, DEFAULT_CONDITIONS)).toEqual([]);
    expect(adjustedRates(targets, base, DEFAULT_CONDITIONS)).toMatchObject({ carbsGPerH: 70, fluidMlPerH: 600, sodiumMgPerH: 500 });
  });
  it('a hot sunny section needs more fluid and sodium, more for heavy salty sweaters', () => {
    const hot = { ...base, dayHighF: 90, cloudPct: 0 };
    const avg = adjustedRates(targets, hot, DEFAULT_CONDITIONS);
    expect(avg.fluidMlPerH).toBeGreaterThan(800);
    expect(avg.sodiumMgPerH).toBeGreaterThan(650);
    expect(avg.summary).toMatch(/fluid/);
    const heavy = adjustedRates(targets, hot, { ...DEFAULT_CONDITIONS, sweat: 'heavy', saltySweater: true });
    expect(heavy.fluidMlPerH).toBeGreaterThan(avg.fluidMlPerH);
    expect(heavy.sodiumMgPerH).toBeGreaterThan(avg.sodiumMgPerH);
  });
  it('a sensitive stomach gets fewer carbs in heat', () => {
    const r = adjustedRates(targets, { ...base, dayHighF: 88 }, { ...DEFAULT_CONDITIONS, heatSensitiveStomach: true });
    expect(r.carbsGPerH).toBeLessThan(70);
  });
  it('a cold night needs less fluid and a little more carbs', () => {
    const r = adjustedRates(targets, { ...base, darkFraction: 1, dayHighF: undefined, lowF: 30 }, DEFAULT_CONDITIONS);
    expect(r.fluidMlPerH).toBeLessThan(600);
    expect(r.carbsGPerH).toBeGreaterThan(70);
  });
  it('altitude and steep climbing add up, within limits', () => {
    const r = adjustedRates(targets, { ...base, highPointFt: 11000, gainPerMile: 500, dayHighF: 100, cloudPct: 0, humidity: 90 }, { ...DEFAULT_CONDITIONS, sweat: 'heavy' });
    expect(r.fluidMlPerH).toBeLessThanOrEqual(600 * 1.9);
    expect(r.adjustments.map((a) => a.key)).toEqual(expect.arrayContaining(['heat', 'sun', 'humidity', 'altitude', 'climbing']));
  });
  it('each adjustment can be turned off, or all of them', () => {
    const hot = { ...base, dayHighF: 95, cloudPct: 0 };
    expect(conditionAdjustments(hot, { ...DEFAULT_CONDITIONS, heat: false }).some((a) => a.key === 'heat')).toBe(false);
    expect(adjustedRates(targets, hot, { ...DEFAULT_CONDITIONS, auto: false }).fluidMlPerH).toBe(600);
  });
});

describe('card and alarms use the adjusted rates', () => {
  it('a hot afternoon section packs more water than a mild one, and says why', () => {
    const start = Date.UTC(2026, 4, 2, 13);
    const r = demoRace(start);
    const st = sortedStations(r);
    const hours = (tempF: number) => Array.from({ length: 48 }, (_, i) => ({ time: start + i * 3_600_000, tempF, precipProb: 0, cloudPct: 0, humidity: 30 }));
    r.forecasts = [{ stationId: st[0].id, fetchedAt: start, hours: hours(60) }];
    const mild = buildCard(r, 0, start)!;
    r.forecasts = [{ stationId: st[0].id, fetchedAt: start, hours: hours(95) }];
    const hot = buildCard(r, 0, start)!;
    expect(hot.supplies.rates.fluidMlPerH).toBeGreaterThan(mild.supplies.rates.fluidMlPerH);
    expect(hot.supplies.needed.fluidMl).toBeGreaterThan(mild.supplies.needed.fluidMl);
    expect(hot.notes[0]).toMatch(/^Conditions: \+\d+% fluid/);
    expect(hot.why.join(' ')).toMatch(/Adjusted from your normal rates/);
  });
  it('alarms use the rates saved when leaving', () => {
    const r = newRace();
    r.targets.fluidMlPerH = 600;
    expect(doseFor(r, 'fluid').text).toMatch(/^Drink 200 ml/);
  });
});

describe('stops are counted once', () => {
  it('a predicted finish from results already includes aid station time', () => {
    const r = demoRace(Date.UTC(2026, 4, 2, 13));
    r.plan.goalFinishMin = undefined;
    r.plan.pacing = { mode: 'results', points: [{ miles: 100, minutes: 1800 }] };
    const p = buildGoalPlan(r.start, sortedStations(r), r.sections, r.plan, r.prediction);
    const m = fitPaceModel(r.plan.pacing.points, r.prediction)!;
    const total = r.sections.reduce((a, s) => a + s.miles + (s.gainOverrideFt ?? s.gainFt) / 528, 0);
    expect(p.totalMovingMin + p.totalStopMin).toBeCloseTo(cumulativeMinutes(m, total), 0);
  });
});

describe('sensible defaults', () => {
  it('no sun adjustment without a forecast', () => {
    const c = { darkFraction: 0, gainPerMile: 0, hasForecast: false };
    expect(conditionAdjustments(c, DEFAULT_CONDITIONS).some((a) => a.key === 'sun')).toBe(false);
  });
  it('a new race starts next Saturday at 6:00 local time', async () => {
    const { nextSaturday6am } = await import('../src/engine/setup');
    const { formatDayClock } = await import('../src/engine/time');
    const t = nextSaturday6am('America/Denver', Date.UTC(2026, 10, 30, 12)); // Mon Nov 30
    expect(formatDayClock(t, 'America/Denver')).toBe('Sat 6:00am');
    expect(t - Date.UTC(2026, 10, 30, 12)).toBeLessThan(7 * 86_400_000);
  });
});
