// Quick long runs for practice: planned by time (distance optional), with
// the runner's food, targets and alarms copied from their latest race.

import { newRace, uid } from './defaults';
import type { AidStation, Race, Section } from './types';

export interface LongRunInput {
  name?: string;
  start: number;
  durationMin: number;
  /** optional total distance and climb */
  distanceMi?: number;
  gainFt?: number;
  /** refill stops (car, loop, store) every this many minutes; 0 or undefined = none */
  refillEveryMin?: number;
  /** optional location, used for sunrise and sunset */
  lat?: number;
  lon?: number;
  timezone?: string;
  /** copy food, targets, alarms and settings from this race */
  template?: Race;
}

export function createLongRun(input: LongRunInput): Race {
  const base = newRace(input.name || 'Long run', input.start);
  const t = input.template;
  const race: Race = {
    ...base,
    kind: 'long_run',
    timezone: input.timezone ?? t?.timezone ?? base.timezone,
    foods: t ? structuredClone(t.foods) : base.foods,
    targets: t ? structuredClone(t.targets) : base.targets,
    capacity: t ? structuredClone(t.capacity) : base.capacity,
    gear: t ? structuredClone(t.gear) : base.gear,
    prediction: t ? structuredClone(t.prediction) : base.prediction,
    alarms: t ? structuredClone(t.alarms) : base.alarms,
    units: t ? structuredClone(t.units) : base.units,
    conditions: t?.conditions ? structuredClone(t.conditions) : base.conditions,
    plan: { ...base.plan, stopMinByType: { ...base.plan.stopMinByType, water: 5 }, fadePct: 0 },
  };

  const total = Math.max(10, input.durationMin);
  const every = input.refillEveryMin && input.refillEveryMin > 0 && input.refillEveryMin < total ? input.refillEveryMin : undefined;
  // Boundaries in minutes from the start: 0, every, 2*every, ..., total
  const marks = [0];
  if (every) for (let m = every; m < total - 5; m += every) marks.push(m);
  marks.push(total);

  const dist = input.distanceMi && input.distanceMi > 0 ? input.distanceMi : undefined;
  const mileAt = (min: number) => (dist ? Math.round(((dist * min) / total) * 10) / 10 : 0);
  const stations: AidStation[] = marks.map((m, i) => ({
    id: uid('st'),
    name: i === 0 ? 'Start' : i === marks.length - 1 ? 'Finish' : `Refill ${i}`,
    // Timed runs have no distance: space stations 0.001 apart so they stay ordered.
    mile: dist ? mileAt(m) : i * 0.001,
    type: i === 0 ? 'start' : i === marks.length - 1 ? 'finish' : 'water',
    lat: input.lat,
    lon: input.lon,
  }));
  const sections: Section[] = [];
  for (let i = 0; i < marks.length - 1; i++) {
    const min = marks[i + 1] - marks[i];
    const miles = dist ? Math.round((mileAt(marks[i + 1]) - mileAt(marks[i])) * 100) / 100 : 0;
    const gain = dist && input.gainFt ? Math.round((input.gainFt * min) / total) : 0;
    sections.push({
      fromId: stations[i].id,
      toId: stations[i + 1].id,
      miles,
      gainFt: gain,
      lossFt: gain,
      goalMinutesOverride: min,
      // Timed: measure the section in "plan pace units" so actual vs plan still works.
      effortMilesOverride: dist ? undefined : min / race.plan.defaultPaceMinPerEffortMile,
    });
  }
  return { ...race, stations, sections };
}

/** Latest race or long run with food set up, to copy settings from. */
export function latestTemplate(races: Race[]): Race | undefined {
  return [...races].filter((r) => r.foods.length).sort((a, b) => b.createdAt - a.createdAt)[0];
}
