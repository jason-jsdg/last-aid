// Race-mode derivations: phase, completed sections, and the Aid Station Card.

import { sectionHighPoint } from './course';
import { sectionEffortMiles } from './effort';
import { adjustedRates, type AdjustedRates, type SectionConditions } from './conditions';
import { estimateTemps, gearFor, type GearLine } from './gear';
import { buildGoalPlan, type GoalPlan } from './plan';
import { currentPace, cutoffStatus, planDelta, predictSection, type CompletedSection, type CutoffStatus, type SectionPrediction } from './predict';
import { darkIntervals, type Interval } from './sun';
import { planSupplies, servingsForDose, type Carrying, type SupplyPlan } from './supply';
import { crossesMidnight, formatClock, formatDuration, speakClock, speakDuration } from './time';
import type { AidStation, FoodItem, IntakeLog, Race, RacePhase, Section, StationLog } from './types';
import { countOf, fmtDist, fmtFluid, fmtGain, speakDist, speakElev, speakFluid } from './units';

const MIN = 60_000;
const HOUR = 60 * MIN;

export function sortedStations(race: Race): AidStation[] {
  return [...race.stations].sort((a, b) => a.mile - b.mile);
}

export function logFor(race: Race, stationId: string): StationLog | undefined {
  return race.stationLogs.find((l) => l.stationId === stationId);
}

export function getPhase(race: Race): RacePhase {
  const st = sortedStations(race);
  for (let i = st.length - 1; i >= 0; i--) {
    const log = logFor(race, st[i].id);
    if (!log) continue;
    const isFinish = i === st.length - 1;
    if (isFinish && log.arrivedAt !== undefined) return { kind: 'finished', finishedAt: log.arrivedAt };
    if (log.departedAt !== undefined) return { kind: 'moving', fromIndex: i, departedAt: log.departedAt };
    if (log.arrivedAt !== undefined) {
      const open = log.sleeps?.find((s) => s.end === undefined);
      if (open) return { kind: 'sleeping', index: i, arrivedAt: log.arrivedAt, sleepStart: open.start };
      return { kind: 'at_station', index: i, arrivedAt: log.arrivedAt };
    }
  }
  return { kind: 'not_started' };
}

export interface CompletedWithIndex extends CompletedSection {
  index: number;
  departedAt: number;
  arrivedAt: number;
}

/** Sections with both a departure and the next arrival logged, in order. */
export function completedSections(race: Race, beforeIndex = Infinity): CompletedWithIndex[] {
  const st = sortedStations(race);
  const out: CompletedWithIndex[] = [];
  for (let i = 0; i < st.length - 1 && i < beforeIndex; i++) {
    const dep = logFor(race, st[i].id)?.departedAt;
    const arr = logFor(race, st[i + 1].id)?.arrivedAt;
    const sec = race.sections[i];
    if (dep === undefined || arr === undefined || !sec) continue;
    // Ignore impossible sections (a tap a few seconds after leaving).
    if (arr - dep < MIN) continue;
    out.push({
      index: i,
      departedAt: dep,
      arrivedAt: arr,
      effortMiles: sectionEffortMiles(sec, race.prediction),
      movingMin: (arr - dep) / MIN,
    });
  }
  return out;
}

/** The goal plan, anchored on the actual start tap once the race has begun. */
export function goalPlan(race: Race): GoalPlan {
  const st = sortedStations(race);
  const actualStart = st[0] ? logFor(race, st[0].id)?.departedAt : undefined;
  return buildGoalPlan(actualStart ?? race.start, st, race.sections, race.plan, race.prediction);
}

/** Darkness at the section's midpoint between its two stations. */
export function sectionDarkness(race: Race, index: number, from: number, to: number): Interval[] {
  const st = sortedStations(race);
  const a = st[index], b = st[index + 1];
  const pts = [a, b].filter((s) => s && s.lat !== undefined && s.lon !== undefined) as Required<Pick<AidStation, 'lat' | 'lon'>>[];
  if (!pts.length) return [];
  const lat = pts.reduce((x, p) => x + p.lat, 0) / pts.length;
  const lon = pts.reduce((x, p) => x + p.lon, 0) / pts.length;
  return darkIntervals(lat, lon, from, to, race.gear.darkMode);
}

/** Food items still in the pack after a section: only explicitly skipped doses count (conservative). */
export function estimateCarrying(race: Race, stationIndex: number): Carrying {
  const st = sortedStations(race);
  const here = st[stationIndex];
  if (race.packOverride && race.packOverride.stationId === here?.id) {
    return { items: { ...race.packOverride.items }, waterMl: race.packOverride.waterMl };
  }
  if (stationIndex <= 0) return { items: {}, waterMl: 0 };
  const prev = st[stationIndex - 1];
  const prevLog = logFor(race, prev.id);
  const hereLog = logFor(race, here.id);
  const packed = prevLog?.packed;
  if (!packed || prevLog?.departedAt === undefined) return { items: {}, waterMl: 0 };
  const end = hereLog?.arrivedAt ?? Date.now();
  const skipped: Record<string, number> = {};
  for (const l of race.intake) {
    if (l.time < prevLog.departedAt || l.time > end) continue;
    if (l.status === 'skipped' && l.foodItemId) skipped[l.foodItemId] = (skipped[l.foodItemId] ?? 0) + l.quantity;
  }
  const items: Record<string, number> = {};
  for (const [id, n] of Object.entries(skipped)) {
    const have = Math.min(packed.items[id] ?? 0, Math.floor(n));
    if (have > 0) items[id] = have;
  }
  return { items, waterMl: 0 };
}

export interface IntakeBalance {
  movingHours: number;
  consumed: { carbsG: number; fluidMl: number; sodiumMg: number };
  target: { carbsG: number; fluidMl: number; sodiumMg: number };
  /** true when the runner has logged anything */
  tracked: boolean;
}

export function nutrientsOf(log: IntakeLog, foods: FoodItem[]): { carbsG: number; fluidMl: number; sodiumMg: number; calories: number } {
  const f = log.foodItemId ? foods.find((x) => x.id === log.foodItemId) : undefined;
  if (log.carbsG !== undefined || log.sodiumMg !== undefined || log.fluidMl !== undefined) {
    return {
      carbsG: log.carbsG ?? 0,
      fluidMl: log.fluidMl ?? 0,
      sodiumMg: log.sodiumMg ?? 0,
      calories: f ? f.calories * log.quantity : (log.carbsG ?? 0) * 4,
    };
  }
  return {
    carbsG: (f?.carbsG ?? 0) * log.quantity,
    fluidMl: (f?.fluidMl ?? 0) * log.quantity + (log.waterMl ?? 0),
    sodiumMg: (f?.sodiumMg ?? 0) * log.quantity,
    calories: (f?.calories ?? 0) * log.quantity,
  };
}

export function intakeBalance(race: Race, until: number): IntakeBalance {
  const movingMin = completedSections(race).filter((s) => s.arrivedAt <= until).reduce((a, s) => a + s.movingMin, 0);
  const movingHours = movingMin / 60;
  const consumed = { carbsG: 0, fluidMl: 0, sodiumMg: 0 };
  let tracked = false;
  for (const l of race.intake) {
    if (l.time > until) continue;
    tracked = true;
    if (l.status !== 'done') continue;
    const n = nutrientsOf(l, race.foods);
    consumed.carbsG += n.carbsG;
    consumed.fluidMl += n.fluidMl;
    consumed.sodiumMg += n.sodiumMg;
  }
  return {
    movingHours,
    consumed,
    target: {
      carbsG: race.targets.carbsGPerH * movingHours,
      fluidMl: race.targets.fluidMlPerH * movingHours,
      sodiumMg: race.targets.sodiumMgPerH * movingHours,
    },
    tracked,
  };
}

export function primaryCarbFood(foods: FoodItem[]): FoodItem | undefined {
  return foods.filter((f) => f.carbShare > 0 && f.carbsG > 0 && f.fluidMl === 0).sort((a, b) => b.carbShare - a.carbShare)[0]
    ?? foods.filter((f) => f.carbsG > 0).sort((a, b) => b.carbShare - a.carbShare)[0];
}

export interface CardLine {
  key: string;
  text: string;
  reason?: string;
  uncertain?: boolean;
}

export interface AidStationCard {
  stationIndex: number;
  here: AidStation;
  next: AidStation;
  section: Section;
  prediction: SectionPrediction;
  supplies: SupplyPlan;
  /** condition adjustments applied to the rates, if any */
  adjusted?: AdjustedRates;
  gear: GearLine[];
  status: string[];
  statusLevel: 'ok' | 'warn' | 'miss';
  cutoff: CutoffStatus;
  deltaMin?: number;
  headline: string;
  etaText: string;
  arriveText: string;
  take: CardLine[];
  gearLines: CardLine[];
  notes: string[];
  why: string[];
  speech: string;
}

/**
 * Build the Aid Station Card for leaving station `index` at `departAt`.
 * `arrivedAt` is the time the runner reached this station (for plan comparison).
 */
export function buildCard(race: Race, index: number, departAt: number, arrivedAt?: number): AidStationCard | undefined {
  const st = sortedStations(race);
  const here = st[index];
  const next = st[index + 1];
  const section = race.sections[index];
  if (!here || !next || !section) return undefined;
  const u = race.units.system;
  const tz = race.timezone;
  const plan = goalPlan(race);
  const goalPace = plan.sections[index]?.goalPace ?? race.plan.defaultPaceMinPerEffortMile;
  const done = completedSections(race, index);
  const pace = currentPace(done, goalPace, race.prediction);
  const effort = sectionEffortMiles(section, race.prediction);
  // Darkness for a generous window so iteration has data.
  const roughSlow = effort * pace.pace * race.prediction.slowMultiplier * (1 + race.prediction.nightFactor) * MIN;
  const darkness = sectionDarkness(race, index, departAt - 12 * HOUR, departAt + roughSlow + 12 * HOUR);
  const prediction = predictSection(effort, departAt, pace, darkness, race.prediction);
  const window: Interval = [departAt, prediction.slowArrival];

  const forecast = race.forecasts.find((f) => f.stationId === here.id)?.hours;
  const temps = estimateTemps({
    forecast,
    window,
    stationFt: here.elevationFt,
    highPointFt: sectionHighPoint(section),
    lapsePer1000: race.gear.lapseRateFPer1000,
  });
  const carrying = estimateCarrying(race, index);
  const hoursInWindow = (forecast ?? []).filter((h) => h.time + HOUR > window[0] && h.time <= window[1]);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);
  const conditions: SectionConditions = {
    dayHighF: prediction.darkFraction < 0.9 ? temps.highF : undefined,
    lowF: temps.lowF,
    darkFraction: prediction.darkFraction,
    cloudPct: avg(hoursInWindow.map((h) => h.cloudPct).filter((x): x is number => x !== undefined)),
    humidity: hoursInWindow.some((h) => h.humidity !== undefined) ? Math.max(...hoursInWindow.map((h) => h.humidity ?? 0)) : undefined,
    highPointFt: sectionHighPoint(section),
    gainPerMile: section.miles > 0 ? (section.gainOverrideFt ?? section.gainFt) / section.miles : 0,
    hasForecast: temps.hasForecast,
  };
  const adjusted = race.conditions?.auto ? adjustedRates(race.targets, conditions, race.conditions) : undefined;
  const supplies = planSupplies({
    rates: adjusted,
    targets: race.targets,
    highTempF: temps.highF,
    slowMin: prediction.slowMin,
    sectionMiles: section.miles,
    waterSourcesMi: section.waterSourcesMi,
    foods: race.foods,
    carrying,
    capacity: race.capacity,
  });
  const gear = gearFor({
    window,
    darkness,
    temps,
    settings: race.gear,
    formatTime: (t) => formatClock(t, tz),
    crossesMidnight: crossesMidnight(departAt, prediction.slowArrival, tz),
  });

  // Status
  const status: string[] = [];
  const speechStatus: string[] = [];
  let deltaMin: number | undefined;
  const plannedHere = plan.stations.find((p) => p.stationId === here.id);
  if (plan.hasGoal && plannedHere && arrivedAt !== undefined && index > 0) {
    deltaMin = planDelta(arrivedAt, plannedHere.plannedArrival);
    const abs = Math.abs(deltaMin);
    if (abs < 5) {
      status.push('On plan.');
      speechStatus.push('On plan.');
    } else {
      status.push(`${formatDuration(abs)} ${deltaMin > 0 ? 'behind' : 'ahead of'} plan.`);
      speechStatus.push(`${speakDuration(abs)} ${deltaMin > 0 ? 'behind' : 'ahead of'} plan.`);
    }
  }
  const cutoff = cutoffStatus(next.cutoff, prediction.slowArrival, race.prediction.cutoffWarnMin);
  let statusLevel: 'ok' | 'warn' | 'miss' = 'ok';
  if (cutoff.level !== 'none' && cutoff.marginMin !== undefined) {
    if (cutoff.level === 'miss') {
      statusLevel = 'miss';
      status.push(`Slow case MISSES the cutoff by ${formatDuration(-cutoff.marginMin)}. Keep stops short.`);
      speechStatus.push(`Warning. The slow case misses the cutoff by ${speakDuration(-cutoff.marginMin)}. Keep this stop short.`);
    } else {
      if (cutoff.level === 'warn') statusLevel = 'warn';
      status.push(`${formatDuration(cutoff.marginMin)} ahead of cutoff${cutoff.level === 'warn' ? '. Tight.' : '.'}`);
      speechStatus.push(`${speakDuration(cutoff.marginMin)} ahead of cutoff${cutoff.level === 'warn' ? '. That is tight.' : '.'}`);
    }
  }

  // Take lines
  const take: CardLine[] = supplies.take.map((t) => ({
    key: `food:${t.foodId}`,
    text: countOf(t.servings, t.name),
    reason: t.reason || undefined,
  }));
  const w = supplies.water;
  if (w.waterMl > 0 || w.fillEverything) {
    take.push({
      key: 'water',
      text: `${fmtFluid(w.waterMl, u)} water`,
      reason: w.reason.replace(/(\d+(\.\d+)?) mi\b/g, (_, n) => fmtDist(Number(n), u)),
    });
  }
  const gearLines: CardLine[] = gear.map((g) => ({ key: `gear:${g.item}`, text: g.item, reason: g.reason, uncertain: g.uncertain }));

  // Notes
  const notes: string[] = [...supplies.warnings];
  if (adjusted?.summary) notes.unshift(`Conditions: ${adjusted.summary}.`);
  const bal = intakeBalance(race, arrivedAt ?? departAt);
  if (bal.tracked && bal.movingHours > 1) {
    const deficit = bal.target.carbsG - bal.consumed.carbsG;
    const food = primaryCarbFood(race.foods);
    if (food && deficit >= food.carbsG) {
      const n = Math.min(3, servingsForDose(deficit, food.carbsG));
      notes.push(`You're ${Math.round(deficit)} g behind on carbs. Eat ${countOf(n, food.name)} now, before you leave.`);
    }
    const fDef = bal.target.fluidMl - bal.consumed.fluidMl;
    if (fDef > 750) notes.push(`You're about ${fmtFluid(fDef, u)} behind on fluid. Drink here.`);
  }
  if (here.type === 'sleep' || here.type === 'dropbag') {
    notes.push('Eat a real meal here. It does not come out of your pack.');
  }
  if (!race.forecasts.length) notes.push('No forecast saved. Temperature calls are rough.');

  // Shown rounded to 5 minutes; the slow end always rounds up.
  const r5 = (m: number) => Math.round(m / 5) * 5;
  const up5 = (m: number) => Math.ceil(m / 5) * 5;
  const likelyShown = r5(prediction.likelyMin);
  const slowShown = up5(prediction.slowMin);
  const etaText = `${formatDuration(likelyShown)} to ${formatDuration(slowShown)}`;
  const arriveText = `${formatClock(departAt + likelyShown * MIN, tz)} to ${formatClock(departAt + slowShown * MIN, tz)}`;
  const timed = section.miles <= 0;
  const plannedMin = plan.sections[index]?.goalMovingMin ?? 0;
  const headline = timed
    ? `${next.name}, planned ${formatDuration(plannedMin)}`
    : `${next.name} (mile ${next.mile.toFixed(1)}), ${fmtDist(section.miles, u)}, ${fmtGain(section.gainOverrideFt ?? section.gainFt, u)}`;

  const why: string[] = [
    timed
      ? `Planned by time: ${formatDuration(plannedMin)}. Pace is compared with your plan, not with miles.`
      : `Effort-miles: ${section.miles.toFixed(1)} mi + ${section.gainOverrideFt ?? section.gainFt} ft ÷ ${race.prediction.ftPerEffortMile} = ${effort.toFixed(1)}.`,
    pace.actualPace !== undefined
      ? `Your recent pace is ${pace.actualPace.toFixed(1)} min per effort-mile (last ${pace.sectionsUsed} sections), plan pace ${goalPace.toFixed(1)}. Using ${pace.pace.toFixed(1)} (${Math.round(pace.actualWeight * 100)}% actual).`
      : `No completed sections yet, so using plan pace ${goalPace.toFixed(1)} min per effort-mile.`,
    prediction.darkFraction > 0
      ? `About ${Math.round(prediction.darkFraction * 100)}% in the dark, so +${Math.round((prediction.nightMultiplier - 1) * 100)}% for night.`
      : 'No darkness, no night adjustment.',
    `Fast ${formatDuration(prediction.fastMin)}, likely ${formatDuration(prediction.likelyMin)}, slow ${formatDuration(prediction.slowMin)}. Supplies are sized for the slow case.`,
    ...supplies.why,
    ...(adjusted?.adjustments.length ? [`Adjusted from your normal rates: ${adjusted.adjustments.map((a) => a.reason).join('; ')}.`] : []),
    temps.hasForecast
      ? `Forecast: ${Math.round(temps.highF!)}°F high at the station, about ${Math.round(temps.lowF!)}°F low at the high point (${race.gear.lapseRateFPer1000}°F per 1000 ft).`
      : 'No forecast for this window. Gear calls use day and night only.',
  ];

  // Speech
  const takeSpeech = [
    ...supplies.take.map((t) => countOf(t.servings, t.name)),
    ...(w.waterMl > 0 ? [`${speakFluid(w.waterMl)} of water${w.fillEverything ? ', fill everything' : ''}`] : []),
  ];
  const speech = [
    timed
      ? `Next: ${next.name}.`
      : `Next: ${next.name}. ${speakDist(section.miles, u)}, ${speakElev(section.gainOverrideFt ?? section.gainFt, u)} of climbing.`,
    `${speakDuration(likelyShown)} to ${speakDuration(slowShown)}. Arrive ${speakClock(departAt + likelyShown * MIN, tz)} to ${speakClock(departAt + slowShown * MIN, tz)}.`,
    ...speechStatus,
    takeSpeech.length ? `Take: ${takeSpeech.join(', ')}.` : 'Nothing to add from your food list.',
    gear.length ? `Gear: ${gear.map((g) => g.item.replace('+', 'and')).join(', ')}.` : '',
    adjusted?.summary ? `Conditions: ${adjusted.summary.replace(/\(.*\)/, '').trim()}.` : '',
    ...supplies.warnings,
  ]
    .filter(Boolean)
    .join(' ');

  return {
    stationIndex: index,
    here,
    next,
    section,
    prediction,
    supplies,
    adjusted,
    gear,
    status,
    statusLevel,
    cutoff,
    deltaMin,
    headline,
    etaText,
    arriveText,
    take,
    gearLines,
    notes,
    why,
    speech,
  };
}

/** What to record as "packed" when leaving, from a card. */
export function packedFromCard(card: AidStationCard, carrying: Carrying): StationLog['packed'] {
  const items: Record<string, number> = { ...carrying.items };
  for (const t of card.supplies.take) items[t.foodId] = (items[t.foodId] ?? 0) + t.servings;
  return { items, waterMl: card.supplies.water.waterMl + carrying.waterMl };
}

export interface FuelingSummary {
  startedAt: number;
  endedAt: number;
  movingHours: number;
  stopMin: number;
  perHour: { carbsG: number; fluidMl: number; sodiumMg: number; calories: number };
  total: { carbsG: number; fluidMl: number; sodiumMg: number; calories: number };
  target: { carbsG: number; fluidMl: number; sodiumMg: number };
  alarms: { kind: 'carbs' | 'fluid' | 'sodium'; done: number; skipped: number }[];
  feelingBad: number;
  logged: boolean;
}

/** Whole-run intake versus target, for practice runs and post-race review. */
export function fuelingSummary(race: Race, now = Date.now()): FuelingSummary | undefined {
  const st = sortedStations(race);
  const startedAt = st[0] ? logFor(race, st[0].id)?.departedAt : undefined;
  if (startedAt === undefined) return undefined;
  const fin = logFor(race, st[st.length - 1].id)?.arrivedAt;
  const endedAt = fin ?? now;
  let stopMin = 0;
  for (const s of st.slice(1, -1)) {
    const l = logFor(race, s.id);
    if (l?.arrivedAt === undefined) continue;
    const leave = l.departedAt ?? Math.min(endedAt, now);
    if (leave > l.arrivedAt) stopMin += (leave - l.arrivedAt) / MIN;
  }
  const movingHours = Math.max(0, (endedAt - startedAt) / HOUR - stopMin / 60);
  const sum = { carbsG: 0, fluidMl: 0, sodiumMg: 0, calories: 0 };
  const alarms = (['carbs', 'fluid', 'sodium'] as const).map((kind) => ({ kind, done: 0, skipped: 0 }));
  let logged = false;
  for (const l of race.intake) {
    if (l.time < startedAt || l.time > endedAt) continue;
    logged = true;
    if (l.alarmKind) {
      const a = alarms.find((x) => x.kind === l.alarmKind)!;
      if (l.status === 'done') a.done++;
      else a.skipped++;
    }
    if (l.status !== 'done') continue;
    const n = nutrientsOf(l, race.foods);
    sum.carbsG += n.carbsG;
    sum.fluidMl += n.fluidMl;
    sum.sodiumMg += n.sodiumMg;
    sum.calories += n.calories;
  }
  const h = movingHours > 0 ? movingHours : 1;
  return {
    startedAt,
    endedAt,
    movingHours,
    stopMin,
    total: sum,
    perHour: { carbsG: sum.carbsG / h, fluidMl: sum.fluidMl / h, sodiumMg: sum.sodiumMg / h, calories: sum.calories / h },
    target: { carbsG: race.targets.carbsGPerH, fluidMl: race.targets.fluidMlPerH, sodiumMg: race.targets.sodiumMgPerH },
    alarms,
    feelingBad: race.notes.filter((n) => n.kind === 'feeling_bad' && n.time >= startedAt && n.time <= endedAt).length,
    logged,
  };
}

/** Hours without any tap before a race in progress counts as forgotten. */
export const STALE_HOURS = 8;

/** Most recent thing the runner did: arrivals, departures, sleep, intake, notes, alarm answers. */
export function lastActivity(race: Race): number {
  const times: number[] = [race.resumedAt ?? 0];
  for (const l of race.stationLogs) {
    times.push(l.arrivedAt ?? 0, l.departedAt ?? 0);
    for (const s of l.sleeps ?? []) times.push(s.start, s.end ?? 0);
  }
  for (const i of race.intake) times.push(i.time);
  for (const n of race.notes) times.push(n.time);
  for (const t of Object.values(race.alarmState?.lastHandled ?? {})) times.push(t ?? 0);
  return Math.max(...times);
}

/**
 * A race still marked in progress that nobody has touched for hours, like a
 * test run that was never ended. Its alarms stay quiet until the runner
 * says to keep going. A sleep with a wake-up alarm still ahead is not stale.
 */
export function isStale(race: Race, now = Date.now(), hours = STALE_HOURS): boolean {
  const k = getPhase(race).kind;
  if (k !== 'moving' && k !== 'at_station' && k !== 'sleeping') return false;
  if (k === 'sleeping' && race.wakeAt !== undefined && race.wakeAt > now) return false;
  return now - lastActivity(race) > hours * HOUR;
}

/** Per-hour rates for right now: the current section's adjusted rates, else the runner's normal ones. */
export function currentRates(race: Race): { carbsGPerH: number; fluidMlPerH: number; sodiumMgPerH: number; summary?: string } {
  const ph = getPhase(race);
  if (ph.kind === 'moving') {
    const r = logFor(race, sortedStations(race)[ph.fromIndex].id)?.rates;
    if (r) return r;
  }
  return race.targets;
}
