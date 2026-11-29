import { sectionGain, sectionLoss } from './course';
import type { PredictionSettings, Section } from './types';

/**
 * effort_miles = miles + gain_ft / ftPerEffortMile (+ optional descent term).
 * The default 528 ft treats 100 m of climbing as about 1 km of flat running.
 */
export function effortMiles(
  miles: number,
  gainFt: number,
  lossFt = 0,
  cfg: Pick<PredictionSettings, 'ftPerEffortMile' | 'descentFtPerEffortMile'> = {
    ftPerEffortMile: 528,
    descentFtPerEffortMile: 0,
  },
): number {
  const climb = cfg.ftPerEffortMile > 0 ? gainFt / cfg.ftPerEffortMile : 0;
  const descent = cfg.descentFtPerEffortMile > 0 ? lossFt / cfg.descentFtPerEffortMile : 0;
  return miles + climb + descent;
}

export function sectionEffortMiles(
  s: Section,
  cfg: Pick<PredictionSettings, 'ftPerEffortMile' | 'descentFtPerEffortMile'>,
): number {
  if (s.effortMilesOverride !== undefined) return s.effortMilesOverride;
  return effortMiles(s.miles, sectionGain(s), sectionLoss(s), cfg);
}
