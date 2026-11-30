// Periodic intake alarm doses (spec 3.4).

import { currentRates, primaryCarbFood } from './race';
import { alarmDose, servingsForDose } from './supply';
import type { AlarmKind, FoodItem, Race } from './types';
import { countOf, fmtFluid } from './units';

export interface Dose {
  kind: AlarmKind;
  amount: number;
  unit: 'g' | 'ml' | 'mg';
  foodId?: string;
  servings?: number;
  text: string;
  speech: string;
}

export const DEFAULT_VIBRATION: Record<AlarmKind, number[]> = {
  carbs: [400, 150, 400],
  fluid: [150, 100, 150, 100, 150],
  sodium: [900],
};

function sodiumFood(foods: FoodItem[]): FoodItem | undefined {
  return foods.filter((f) => f.sodiumSupplement && f.sodiumMg > 0).sort((a, b) => b.sodiumMg - a.sodiumMg)[0];
}


export function intervalFor(race: Race, kind: AlarmKind): number {
  const a = race.alarms;
  return a.shared ? a.sharedIntervalMin : a.alarms.find((x) => x.kind === kind)?.intervalMin ?? 30;
}

export function doseFor(race: Race, kind: AlarmKind, carriedOver = 0): Dose {
  const interval = intervalFor(race, kind);
  const u = race.units.system;
  if (kind === 'carbs') {
    const amount = alarmDose(currentRates(race).carbsGPerH, interval, carriedOver);
    const f = primaryCarbFood(race.foods);
    const servings = f ? servingsForDose(amount, f.carbsG) : undefined;
    const g = Math.round(amount);
    return {
      kind,
      amount,
      unit: 'g',
      foodId: f?.id,
      servings,
      text: f && servings ? `Take ${g}g: ${countOf(servings, f.name)}` : `Take ${g}g carbs`,
      speech: f && servings ? `Eat ${countOf(servings, f.name)}. ${g} grams of carbs.` : `Eat ${g} grams of carbs.`,
    };
  }
  if (kind === 'fluid') {
    const amount = alarmDose(currentRates(race).fluidMlPerH, interval, carriedOver);
    const ml = Math.round(amount / 25) * 25;
    return { kind, amount, unit: 'ml', text: `Drink ${fmtFluid(ml, u)}`, speech: `Drink ${ml} milliliters.` };
  }
  const amount = alarmDose(currentRates(race).sodiumMgPerH, interval, carriedOver);
  const f = sodiumFood(race.foods);
  const servings = f ? Math.max(1, Math.round(amount / f.sodiumMg)) : undefined;
  const mg = Math.round(amount);
  return {
    kind,
    amount,
    unit: 'mg',
    foodId: f?.id,
    servings,
    text: f && servings ? `Take ${mg}mg sodium: ${countOf(servings, f.name)}` : `Take ${mg}mg sodium`,
    speech: f && servings ? `Take ${countOf(servings, f.name)}. ${mg} milligrams of sodium.` : `Take ${mg} milligrams of sodium.`,
  };
}

export const KIND_LABEL: Record<AlarmKind, string> = { carbs: 'Carbs', fluid: 'Fluid', sodium: 'Sodium' };

/** Enabled alarm kinds. In shared mode every enabled kind fires together. */
export function enabledKinds(race: Race): AlarmKind[] {
  return race.alarms.alarms.filter((a) => a.enabled).map((a) => a.kind);
}

/**
 * Next due time for a kind given an anchor (departure) and the last
 * handled time. Pure, so it can be recomputed whenever the app opens.
 */
export function nextDue(anchor: number, intervalMin: number, lastHandled: number | undefined, now: number): number {
  const step = intervalMin * 60_000;
  if (lastHandled !== undefined && lastHandled >= anchor) return lastHandled + step;
  let t = anchor + step;
  // Don't fire a pile of missed alarms after the phone was closed for a while.
  if (t < now - step) t = anchor + Math.floor((now - anchor) / step) * step;
  return t;
}
