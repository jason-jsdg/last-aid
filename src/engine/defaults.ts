import { DEFAULT_VIBRATION } from './alarms';
import { DEFAULT_CONDITIONS } from './conditions';
import type { FoodItem, Race } from './types';

let counter = 0;
export function uid(prefix = 'id'): string {
  counter = (counter + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}${counter.toString(36)}`;
}

export function defaultFoods(): FoodItem[] {
  return [
    { id: uid('food'), name: 'Gel', calories: 100, carbsG: 22, sodiumMg: 60, fluidMl: 0, carbShare: 3, sodiumSupplement: false, aliases: ['gu', 'goo'], quickLog: true },
    { id: uid('food'), name: 'Tailwind bottle', calories: 200, carbsG: 50, sodiumMg: 620, fluidMl: 500, carbShare: 1, sodiumSupplement: false, aliases: ['tailwind', 'tail wind', 'drink mix'], quickLog: true },
    { id: uid('food'), name: 'Salt cap', calories: 0, carbsG: 0, sodiumMg: 215, fluidMl: 0, carbShare: 0, sodiumSupplement: true, aliases: ['salt', 'salt stick', 'salt pill', 'electrolyte cap'], quickLog: true },
    { id: uid('food'), name: 'Burrito', calories: 450, carbsG: 55, sodiumMg: 900, fluidMl: 0, carbShare: 0, sodiumSupplement: false, aliases: ['wrap', 'quesadilla'], quickLog: true },
  ];
}

export function guessTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function newRace(name = 'New race', start = Date.now() + 7 * 86_400_000): Race {
  return {
    id: uid('race'),
    name,
    start,
    timezone: guessTimezone(),
    createdAt: Date.now(),
    stations: [],
    sections: [],
    foods: defaultFoods(),
    targets: { carbsGPerH: 70, fluidMlPerH: 600, sodiumMgPerH: 500, bands: [{ aboveF: 80, fluidMlPerH: 800, sodiumMgPerH: 700 }] },
    capacity: { fluidMl: 2500, foodServingsSoftLimit: 16, description: '2 × 500 ml soft flasks + 1.5 L bladder' },
    gear: {
      darkMode: 'sunset',
      jacketBelowF: 45,
      glovesHatBelowF: 35,
      spareBatteryDarkHours: 2,
      spareBatteryAfterMidnight: true,
      headlampShortMin: 60,
      rainProbPct: 40,
      sunProtection: true,
      lapseRateFPer1000: 3.5,
      custom: [],
    },
    prediction: {
      ftPerEffortMile: 528,
      descentFtPerEffortMile: 0,
      weights: [0.5, 0.3, 0.2],
      fullConfidenceSections: 3,
      nightFactor: 0.05,
      fastMultiplier: 0.9,
      slowMultiplier: 1.2,
      cutoffWarnMin: 60,
    },
    plan: {
      stopMinByType: { start: 0, water: 3, full: 10, dropbag: 20, sleep: 120, finish: 0 },
      fadePct: 0,
      defaultPaceMinPerEffortMile: 15,
    },
    alarms: {
      shared: false,
      sharedIntervalMin: 30,
      alarms: [
        { kind: 'carbs', enabled: true, intervalMin: 30, vibration: DEFAULT_VIBRATION.carbs },
        { kind: 'fluid', enabled: true, intervalMin: 20, vibration: DEFAULT_VIBRATION.fluid },
        { kind: 'sodium', enabled: true, intervalMin: 60, vibration: DEFAULT_VIBRATION.sodium },
      ],
      carryMissed: false,
      snoozeMin: 5,
      speak: true,
    },
    units: { system: 'imperial' },
    conditions: { ...DEFAULT_CONDITIONS },
    forecasts: [],
    checklist: {},
    stationLogs: [],
    intake: [],
    notes: [],
  };
}

/** Fill any settings missing from older saved races. */
export function migrateRace(r: Race): Race {
  const d = newRace(r.name, r.start);
  return {
    ...d,
    ...r,
    targets: { ...d.targets, ...r.targets },
    capacity: { ...d.capacity, ...r.capacity },
    gear: { ...d.gear, ...r.gear },
    prediction: { ...d.prediction, ...r.prediction },
    plan: { ...d.plan, ...r.plan, stopMinByType: { ...d.plan.stopMinByType, ...r.plan?.stopMinByType } },
    alarms: { ...d.alarms, ...r.alarms },
    units: { ...d.units, ...r.units },
    conditions: { ...DEFAULT_CONDITIONS, ...r.conditions },
    forecasts: r.forecasts ?? [],
    checklist: r.checklist ?? {},
    stationLogs: r.stationLogs ?? [],
    intake: r.intake ?? [],
    notes: r.notes ?? [],
  };
}
