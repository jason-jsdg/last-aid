// Pacing from what the runner knows: a goal time, past results, or their
// pace at a few distances. Results and paces become (effort-miles, minutes)
// points, and we fit Riegel's model T = a · E^k, where k is how much the
// runner slows over distance. A goal time then sets a and keeps k.

import { effortMiles } from './effort';
import type { PacePoint, PredictionSettings } from './types';

/** Typical ultra fatigue exponent when we have fewer than two points. */
export const DEFAULT_K = 1.12;
export const MIN_K = 1.02;
export const MAX_K = 1.45;

export interface PaceModel {
  /** minutes for E effort-miles from fresh: a · E^k */
  a: number;
  k: number;
  /** how k was found */
  source: 'default' | 'fitted';
  points: number;
}

export function pointEffort(p: PacePoint, cfg: Pick<PredictionSettings, 'ftPerEffortMile' | 'descentFtPerEffortMile'>): number {
  return effortMiles(p.miles, p.gainFt ?? 0, 0, { ...cfg, descentFtPerEffortMile: 0 });
}

/** Fit a and k from the runner's points (least squares in log space). */
export function fitPaceModel(points: PacePoint[], cfg: Pick<PredictionSettings, 'ftPerEffortMile' | 'descentFtPerEffortMile'>): PaceModel | undefined {
  const xs = points.filter((p) => p.miles > 0 && p.minutes > 0).map((p) => ({ e: pointEffort(p, cfg), t: p.minutes }));
  if (!xs.length) return undefined;
  if (xs.length === 1) {
    const { e, t } = xs[0];
    return { a: t / e ** DEFAULT_K, k: DEFAULT_K, source: 'default', points: 1 };
  }
  const lx = xs.map((p) => Math.log(p.e));
  const ly = xs.map((p) => Math.log(p.t));
  const mx = lx.reduce((s, v) => s + v, 0) / lx.length;
  const my = ly.reduce((s, v) => s + v, 0) / ly.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < lx.length; i++) {
    num += (lx[i] - mx) * (ly[i] - my);
    den += (lx[i] - mx) ** 2;
  }
  // Points at nearly the same distance can't tell us k.
  let k = den > 1e-6 ? num / den : DEFAULT_K;
  k = Math.min(MAX_K, Math.max(MIN_K, k));
  const a = Math.exp(my - k * mx);
  return { a, k, source: den > 1e-6 ? 'fitted' : 'default', points: xs.length };
}

/** Minutes to cover E effort-miles from the start. */
export function cumulativeMinutes(m: PaceModel, e: number): number {
  return e <= 0 ? 0 : m.a * e ** m.k;
}

/** Moving minutes for each section given cumulative effort-mile boundaries. */
export function sectionMinutes(m: PaceModel, efforts: number[]): number[] {
  let x = 0;
  return efforts.map((e) => {
    const t = cumulativeMinutes(m, x + e) - cumulativeMinutes(m, x);
    x += e;
    return t;
  });
}

/** Same model scaled so the whole course takes `movingMin`. */
export function scaleToGoal(m: PaceModel | undefined, totalEffort: number, movingMin: number): PaceModel {
  const k = m?.k ?? DEFAULT_K;
  return { a: movingMin / Math.max(1e-9, totalEffort) ** k, k, source: m?.source ?? 'default', points: m?.points ?? 0 };
}

/** "13:30/mi at 100 mi" → a point. */
export function paceToPoint(miles: number, paceMinPerMile: number, label?: string): PacePoint {
  return { miles, minutes: miles * paceMinPerMile, label };
}

export const DISTANCE_PRESETS: { label: string; miles: number }[] = [
  { label: '50K', miles: 31.07 },
  { label: '50 mi', miles: 50 },
  { label: '100K', miles: 62.14 },
  { label: '100 mi', miles: 100 },
  { label: '200 mi', miles: 200 },
];
