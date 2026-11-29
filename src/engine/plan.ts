// Goal plan: spread a goal finish time across sections by effort, or use
// per-section goals entered by hand.

import { sectionEffortMiles } from './effort';
import type { AidStation, PlanSettings, PredictionSettings, Section } from './types';

const MIN = 60_000;

export interface PlannedSection {
  index: number;
  effortMiles: number;
  goalMovingMin: number;
  goalPace: number;
  /** true when the runner typed this section goal */
  manual: boolean;
}

export interface PlannedStation {
  stationId: string;
  plannedArrival: number;
  plannedStopMin: number;
  plannedDeparture: number;
}

export interface GoalPlan {
  sections: PlannedSection[];
  stations: PlannedStation[];
  totalMovingMin: number;
  totalStopMin: number;
  /** true when a goal finish or manual section goals exist */
  hasGoal: boolean;
}

export function stopMinutes(station: AidStation, plan: PlanSettings, isEnd: boolean): number {
  if (isEnd) return 0;
  return station.plannedStopMin ?? plan.stopMinByType[station.type] ?? 0;
}

export function buildGoalPlan(
  start: number,
  stations: AidStation[],
  sections: Section[],
  plan: PlanSettings,
  pred: PredictionSettings,
): GoalPlan {
  const sorted = [...stations].sort((a, b) => a.mile - b.mile);
  const efforts = sections.map((s) => sectionEffortMiles(s, pred));
  const totalEffort = efforts.reduce((a, b) => a + b, 0);
  const stops = sorted.map((st, i) => stopMinutes(st, plan, i === 0 || i === sorted.length - 1));
  const totalStopMin = stops.reduce((a, b) => a + b, 0);

  // Fade shape: pace(x) = p0 * (1 + fade * x / E). Weight of each section is
  // the integral of that shape across the section's effort-miles.
  const fade = Math.max(0, plan.fadePct || 0);
  const weights: number[] = [];
  let x = 0;
  for (const e of efforts) {
    const x0 = x, x1 = x + e;
    weights.push(totalEffort > 0 ? e + (fade * (x1 * x1 - x0 * x0)) / (2 * totalEffort) : e);
    x = x1;
  }

  const manual = sections.map((s) => s.goalMinutesOverride);
  const manualTotal = manual.reduce<number>((a, m) => a + (m ?? 0), 0);
  const freeWeight = weights.reduce((a, w, i) => a + (manual[i] === undefined ? w : 0), 0);

  let p0: number;
  const hasManual = manual.some((m) => m !== undefined);
  const hasGoal = plan.goalFinishMin !== undefined || hasManual;
  if (plan.goalFinishMin !== undefined && freeWeight > 0) {
    const movingLeft = plan.goalFinishMin - totalStopMin - manualTotal;
    p0 = Math.max(1, movingLeft) / freeWeight;
  } else if (hasManual) {
    // Use the manual sections' own pace for the rest.
    const manualWeight = weights.reduce((a, w, i) => a + (manual[i] !== undefined ? w : 0), 0);
    p0 = manualWeight > 0 ? manualTotal / manualWeight : plan.defaultPaceMinPerEffortMile;
  } else {
    p0 = plan.defaultPaceMinPerEffortMile;
  }

  const plannedSections: PlannedSection[] = sections.map((_, i) => {
    const goalMovingMin = manual[i] ?? weights[i] * p0;
    return {
      index: i,
      effortMiles: efforts[i],
      goalMovingMin,
      goalPace: efforts[i] > 0 ? goalMovingMin / efforts[i] : p0,
      manual: manual[i] !== undefined,
    };
  });

  const plannedStations: PlannedStation[] = [];
  let t = start;
  sorted.forEach((st, i) => {
    if (i > 0) t += plannedSections[i - 1].goalMovingMin * MIN;
    const arrival = t;
    t += stops[i] * MIN;
    plannedStations.push({ stationId: st.id, plannedArrival: arrival, plannedStopMin: stops[i], plannedDeparture: t });
  });

  return {
    sections: plannedSections,
    stations: plannedStations,
    totalMovingMin: plannedSections.reduce((a, s) => a + s.goalMovingMin, 0),
    totalStopMin,
    hasGoal,
  };
}
