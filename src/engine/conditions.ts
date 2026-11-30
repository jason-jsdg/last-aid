// Condition adjustments (Nov 30, 2026 decision): the runner sets rates for
// normal conditions plus a short profile at the start of setup; each section
// then adjusts automatically for heat, sun, humidity, cold, altitude and
// climbing, with a one-line reason for each change. Every adjustment can be
// turned off. These are rule-of-thumb estimates, not medical advice.

import type { ConditionSettings, Targets } from './types';
import type { Rates } from './supply';

/** "Normal conditions" means about this temperature. */
export const NOMINAL_TEMP_F = 60;

export const DEFAULT_CONDITIONS: ConditionSettings = {
  auto: true,
  sweat: 'average',
  saltySweater: false,
  heatSensitiveStomach: false,
  heat: true,
  sun: true,
  humidity: true,
  cold: true,
  altitude: true,
  climbing: true,
};

const SWEAT_SCALE = { light: 0.6, average: 1, heavy: 1.4 } as const;

export interface SectionConditions {
  /** warmest expected temperature during daylight in the section, °F */
  dayHighF?: number;
  /** coldest expected temperature (night, high point), °F */
  lowF?: number;
  /** share of the section in darkness, 0..1 */
  darkFraction: number;
  /** average cloud cover %, if known */
  cloudPct?: number;
  /** max relative humidity %, if known */
  humidity?: number;
  /** highest point in the section, ft */
  highPointFt?: number;
  /** climbing per mile, ft */
  gainPerMile: number;
  /** forecast available */
  hasForecast: boolean;
}

export interface Adjustment {
  key: keyof Pick<ConditionSettings, 'heat' | 'sun' | 'humidity' | 'cold' | 'altitude' | 'climbing'>;
  fluid: number;
  sodium: number;
  carbs: number;
  reason: string;
}

export interface AdjustedRates extends Rates {
  adjustments: Adjustment[];
  /** short summary for the card, e.g. "hot and sunny: +40% fluid" */
  summary?: string;
}

const pct = (x: number) => `${x > 0 ? '+' : ''}${Math.round(x * 100)}%`;

/** The rule set. Factors are fractions added to the nominal rate. */
export function conditionAdjustments(c: SectionConditions, s: ConditionSettings): Adjustment[] {
  const out: Adjustment[] = [];
  const sweat = SWEAT_SCALE[s.sweat];
  const day = 1 - c.darkFraction;

  // Heat: about +15% fluid per 10°F above 60°F in daylight, scaled by sweat rate.
  if (s.heat && c.dayHighF !== undefined && day > 0.15 && c.dayHighF > NOMINAL_TEMP_F + 5) {
    const f = Math.min(0.9, ((c.dayHighF - NOMINAL_TEMP_F) / 10) * 0.15 * sweat * Math.min(1, day + 0.2));
    const carbs = s.heatSensitiveStomach && c.dayHighF >= 80 ? -0.1 : 0;
    out.push({
      key: 'heat',
      fluid: f,
      sodium: f * (s.saltySweater ? 1.25 : 1),
      carbs,
      reason: `${Math.round(c.dayHighF)}°F: ${pct(f)} fluid${carbs ? ', carbs a bit lower and liquid where you can' : ''}`,
    });
  }
  // Sun: clear daytime sections dry you out faster.
  // Only with a forecast: without one we can't tell clear from cloudy (or, with no location, day from night).
  if (s.sun && c.hasForecast && day > 0.3 && (c.cloudPct ?? 30) < 40 && (c.dayHighF ?? NOMINAL_TEMP_F) >= 55) {
    const f = 0.1 * sweat * day;
    out.push({ key: 'sun', fluid: f, sodium: f, carbs: 0, reason: `mostly in full sun: ${pct(f)} fluid` });
  }
  // Humidity: sweat doesn't evaporate, so you lose more.
  if (s.humidity && (c.humidity ?? 0) >= 70 && (c.dayHighF ?? 0) >= 70) {
    const f = 0.1 * sweat;
    out.push({ key: 'humidity', fluid: f, sodium: f, carbs: 0, reason: `humid (${Math.round(c.humidity!)}%): ${pct(f)} fluid` });
  }
  // Cold or night: less sweat, more energy to stay warm.
  const coldF = c.lowF ?? (c.hasForecast ? undefined : c.darkFraction > 0.5 ? 45 : undefined);
  if (s.cold && coldF !== undefined && coldF < 50 && (c.darkFraction > 0.3 || coldF < 40)) {
    const f = coldF < 35 ? -0.25 : -0.15;
    const carbs = coldF < 40 ? 0.1 : 0;
    out.push({
      key: 'cold',
      fluid: f,
      sodium: f,
      carbs,
      reason: `${c.hasForecast ? `cool (about ${Math.round(coldF)}°F)` : 'night, no forecast'}: ${pct(f)} fluid${carbs ? `, ${pct(carbs)} carbs to stay warm` : ''}`,
    });
  }
  // Altitude: drier air and faster breathing.
  if (s.altitude && (c.highPointFt ?? 0) >= 7000) {
    const f = (c.highPointFt ?? 0) >= 10000 ? 0.2 : 0.1;
    out.push({ key: 'altitude', fluid: f, sodium: 0, carbs: 0, reason: `up to ${Math.round((c.highPointFt ?? 0) / 100) * 100} ft: ${pct(f)} fluid` });
  }
  // Long, steep climbing: harder work per hour.
  if (s.climbing && c.gainPerMile >= 250) {
    const f = c.gainPerMile >= 400 ? 0.15 : 0.08;
    out.push({ key: 'climbing', fluid: f, sodium: f, carbs: f, reason: `steep (${Math.round(c.gainPerMile)} ft per mile): ${pct(f)} fluid and carbs` });
  }
  return out;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Nominal rates adjusted for a section's conditions. */
export function adjustedRates(targets: Targets, c: SectionConditions, s: ConditionSettings | undefined): AdjustedRates {
  const base = { carbsGPerH: targets.carbsGPerH, fluidMlPerH: targets.fluidMlPerH, sodiumMgPerH: targets.sodiumMgPerH };
  if (!s || !s.auto) return { ...base, adjustments: [] };
  const adj = conditionAdjustments(c, s);
  const sum = (k: 'fluid' | 'sodium' | 'carbs') => adj.reduce((a, x) => a + x[k], 0);
  const fluid = clamp(1 + sum('fluid'), 0.6, 1.9);
  const sodium = clamp(1 + sum('sodium'), 0.6, 2.2);
  const carbs = clamp(1 + sum('carbs'), 0.8, 1.25);
  const r: AdjustedRates = {
    carbsGPerH: Math.round(base.carbsGPerH * carbs),
    fluidMlPerH: Math.round((base.fluidMlPerH * fluid) / 10) * 10,
    sodiumMgPerH: Math.round((base.sodiumMgPerH * sodium) / 10) * 10,
    adjustments: adj,
  };
  if (adj.length) {
    const parts: string[] = [];
    if (Math.abs(fluid - 1) >= 0.05) parts.push(`${pct(fluid - 1)} fluid`);
    if (Math.abs(sodium - 1) >= 0.05) parts.push(`${pct(sodium - 1)} sodium`);
    if (Math.abs(carbs - 1) >= 0.05) parts.push(`${pct(carbs - 1)} carbs`);
    const why = adj.map((a) => a.key).join(', ');
    r.summary = parts.length ? `${parts.join(', ')} (${why})` : undefined;
  }
  return r;
}
