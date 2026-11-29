// Section time prediction (spec 4.1).

import { darkFraction, type Interval } from './sun';
import type { PredictionSettings } from './types';

const MIN = 60_000;

export interface CompletedSection {
  effortMiles: number;
  movingMin: number;
}

export function movingPace(s: CompletedSection): number | undefined {
  if (s.effortMiles <= 0 || s.movingMin <= 0) return undefined;
  return s.movingMin / s.effortMiles;
}

export interface PaceEstimate {
  /** blended min per effort-mile, before night factor */
  pace: number;
  /** pace from actual data only (undefined if none) */
  actualPace?: number;
  /** weight given to actual data, 0..1 */
  actualWeight: number;
  sectionsUsed: number;
}

/**
 * Weighted blend of recent actual paces (most recent first gets weights[0]),
 * blended toward the goal-plan pace early in the race.
 */
export function currentPace(completed: CompletedSection[], goalPace: number, cfg: PredictionSettings): PaceEstimate {
  const paces = completed
    .map(movingPace)
    .filter((p): p is number => p !== undefined)
    .reverse(); // most recent first
  const used = paces.slice(0, cfg.weights.length);
  if (used.length === 0) return { pace: goalPace, actualWeight: 0, sectionsUsed: 0 };
  const w = cfg.weights.slice(0, used.length);
  const wSum = w.reduce((a, b) => a + b, 0);
  const actualPace = used.reduce((a, p, i) => a + p * w[i], 0) / wSum;
  const full = Math.max(1, cfg.fullConfidenceSections);
  const actualWeight = Math.min(1, paces.length / full);
  return {
    pace: actualWeight * actualPace + (1 - actualWeight) * goalPace,
    actualPace,
    actualWeight,
    sectionsUsed: used.length,
  };
}

export interface SectionPrediction {
  effortMiles: number;
  pace: PaceEstimate;
  darkFraction: number;
  nightMultiplier: number;
  fastMin: number;
  likelyMin: number;
  slowMin: number;
  departAt: number;
  fastArrival: number;
  likelyArrival: number;
  slowArrival: number;
}

/**
 * Predict the next section. Darkness depends on duration and duration
 * depends on darkness, so iterate a few times until it settles.
 */
export function predictSection(
  effortMiles: number,
  departAt: number,
  pace: PaceEstimate,
  darkness: Interval[],
  cfg: PredictionSettings,
): SectionPrediction {
  const base = effortMiles * pace.pace;
  let likely = base;
  let frac = 0;
  for (let i = 0; i < 4; i++) {
    frac = darkFraction([departAt, departAt + likely * MIN], darkness);
    likely = base * (1 + cfg.nightFactor * frac);
  }
  const fast = likely * cfg.fastMultiplier;
  const slow = likely * cfg.slowMultiplier;
  return {
    effortMiles,
    pace,
    darkFraction: frac,
    nightMultiplier: 1 + cfg.nightFactor * frac,
    fastMin: fast,
    likelyMin: likely,
    slowMin: slow,
    departAt,
    fastArrival: departAt + fast * MIN,
    likelyArrival: departAt + likely * MIN,
    slowArrival: departAt + slow * MIN,
  };
}

export interface CutoffStatus {
  /** minutes, positive = ahead of the slow case */
  marginMin?: number;
  level: 'none' | 'ok' | 'warn' | 'miss';
}

/** Cutoff margin = cutoff at the next station minus the predicted slow arrival. */
export function cutoffStatus(cutoff: number | undefined, slowArrival: number, warnMin: number): CutoffStatus {
  if (cutoff === undefined) return { level: 'none' };
  const marginMin = (cutoff - slowArrival) / MIN;
  if (marginMin < 0) return { marginMin, level: 'miss' };
  if (marginMin < warnMin) return { marginMin, level: 'warn' };
  return { marginMin, level: 'ok' };
}

/** Behind (+) or ahead (-) of plan in minutes. */
export function planDelta(actual: number, planned: number): number {
  return (actual - planned) / MIN;
}
