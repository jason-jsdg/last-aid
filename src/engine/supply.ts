// Supply calculation (spec 4.3). Always sized for the slow case and
// always rounded up.

import { addNutrients, extraElectrolytes, foodNutrients, zeroNutrients, type Nutrients } from './nutrients';
import type { CarryCapacity, FoodItem, Targets } from './types';

export interface Rates {
  carbsGPerH: number;
  fluidMlPerH: number;
  sodiumMgPerH: number;
  /** the band used, if any */
  bandAboveF?: number;
}

/** Pick the hourly rates for a forecast high temperature. */
export function ratesForTemp(targets: Targets, highTempF: number | undefined): Rates {
  const base: Rates = {
    carbsGPerH: targets.carbsGPerH,
    fluidMlPerH: targets.fluidMlPerH,
    sodiumMgPerH: targets.sodiumMgPerH,
  };
  if (highTempF === undefined || !targets.bands.length) return base;
  const band = [...targets.bands].sort((a, b) => b.aboveF - a.aboveF).find((b) => highTempF >= b.aboveF);
  if (!band) return base;
  return {
    carbsGPerH: band.carbsGPerH ?? base.carbsGPerH,
    fluidMlPerH: band.fluidMlPerH ?? base.fluidMlPerH,
    sodiumMgPerH: band.sodiumMgPerH ?? base.sodiumMgPerH,
    bandAboveF: band.aboveF,
  };
}

export interface Carrying {
  items: Record<string, number>;
  waterMl: number;
}

export interface TakeLine {
  foodId: string;
  name: string;
  servings: number;
  /** servings already in the pack */
  alreadyHave: number;
  reason: string;
}

export interface WaterPlan {
  /** plain water to fill, ml (rounded up to 50 ml) */
  waterMl: number;
  /** total fluid needed for the longest dry stretch, ml */
  neededMl: number;
  capacityMl: number;
  /** ml short of the slow case if capacity is too small */
  shortMl: number;
  fillEverything: boolean;
  /** hours of fluid at target rate that fit, when short */
  rationAfterHours?: number;
  /** longest stretch without water, miles */
  dryMiles: number;
  reason: string;
}

export interface SupplyPlan {
  /** every nutrient in the packed food (carried over + to take) */
  pack: Nutrients;
  rates: Rates;
  slowHours: number;
  needed: { carbsG: number; fluidMl: number; sodiumMg: number };
  /** what the full pack provides after packing */
  provided: { carbsG: number; fluidMl: number; sodiumMg: number; calories: number };
  take: TakeLine[];
  water: WaterPlan;
  warnings: string[];
  why: string[];
}

const EPS = 1e-9;
export const ceilUp = (x: number) => Math.max(0, Math.ceil(x - EPS));
export const roundUpTo = (x: number, step: number) => Math.max(0, Math.ceil(x / step - EPS) * step);

/** Longest stretch between water in a section, given water sources as miles from the start. */
export function longestDryStretch(miles: number, waterSourcesMi: number[] = []): number {
  const pts = [0, ...waterSourcesMi.filter((m) => m > 0 && m < miles).sort((a, b) => a - b), miles];
  let longest = 0;
  for (let i = 1; i < pts.length; i++) longest = Math.max(longest, pts[i] - pts[i - 1]);
  return longest;
}

export function planSupplies(args: {
  targets: Targets;
  highTempF?: number;
  slowMin: number;
  sectionMiles: number;
  waterSourcesMi?: number[];
  foods: FoodItem[];
  carrying: Carrying;
  capacity: CarryCapacity;
  /** rates already adjusted for conditions; replaces the temperature bands */
  rates?: Rates;
}): SupplyPlan {
  const { targets, slowMin, foods, carrying, capacity } = args;
  const rates = args.rates ?? ratesForTemp(targets, args.highTempF);
  const slowHours = slowMin / 60;
  const needCarbs = rates.carbsGPerH * slowHours;
  const needSodium = rates.sodiumMgPerH * slowHours;
  const dryMiles = longestDryStretch(args.sectionMiles, args.waterSourcesMi);
  const dryFraction = args.sectionMiles > 0 ? dryMiles / args.sectionMiles : 1;
  const needFluid = rates.fluidMlPerH * slowHours * dryFraction;
  const why: string[] = [];
  const warnings: string[] = [];

  why.push(
    `Slow case is ${fmtH(slowHours)}. ${rates.bandAboveF !== undefined ? `Using your ${rates.bandAboveF}°F+ rates. ` : args.rates ? 'Rates adjusted for this section\'s conditions. ' : ''}` +
      `${rates.carbsGPerH} g carbs, ${rates.fluidMlPerH} ml fluid and ${rates.sodiumMgPerH} mg sodium per hour.`,
  );

  const have = (id: string) => Math.max(0, carrying.items[id] ?? 0);
  const take: Record<string, number> = {};

  // Carbs: leftover items that are not auto-packed still count.
  const carbItems = foods.filter((f) => f.carbShare > 0 && f.carbsG > 0);
  const shareSum = carbItems.reduce((a, f) => a + f.carbShare, 0);
  const otherCarbs = foods
    .filter((f) => !(f.carbShare > 0 && f.carbsG > 0))
    .reduce((a, f) => a + have(f.id) * f.carbsG, 0);
  const carbsToSplit = Math.max(0, needCarbs - otherCarbs);
  for (const f of carbItems) {
    const total = ceilUp((carbsToSplit * f.carbShare) / shareSum / f.carbsG);
    take[f.id] = Math.max(0, total - have(f.id));
  }
  why.push(
    `Carbs: ${Math.round(rates.carbsGPerH)} g/h × ${fmtH(slowHours)} = ${Math.round(needCarbs)} g` +
      (otherCarbs > 0 ? `, minus ${Math.round(otherCarbs)} g you already carry` : '') +
      '. Rounded up to whole servings.',
  );

  // Sodium: count what the carb items already give, top up with a supplement.
  const supplement = foods
    .filter((f) => f.sodiumSupplement && f.sodiumMg > 0)
    .sort((a, b) => b.sodiumMg - a.sodiumMg)[0];
  const sodiumFromOthers = foods
    .filter((f) => f.id !== supplement?.id)
    .reduce((a, f) => a + (have(f.id) + (take[f.id] ?? 0)) * f.sodiumMg, 0);
  if (supplement) {
    const total = ceilUp(Math.max(0, needSodium - sodiumFromOthers) / supplement.sodiumMg);
    take[supplement.id] = Math.max(0, total - have(supplement.id));
  }
  why.push(
    `Sodium: ${Math.round(needSodium)} mg needed, ${Math.round(sodiumFromOthers)} mg comes from your food and drink` +
      (supplement ? `, the rest from ${supplement.name}.` : '. No sodium supplement in your food list.'),
  );
  if (!supplement && sodiumFromOthers + EPS < needSodium) {
    warnings.push(`Sodium is ${Math.round(needSodium - sodiumFromOthers)} mg short. Add a salt item to your food list.`);
  }
  if (!carbItems.length && needCarbs > 0) {
    warnings.push('No food is set to cover carbs. Give at least one food a carb share in My food.');
  }

  // Fluid
  const mixFluid = foods.reduce((a, f) => a + (have(f.id) + (take[f.id] ?? 0)) * f.fluidMl, 0);
  const haveWater = Math.max(0, carrying.waterMl);
  const capacityMl = capacity.fluidMl;
  let water = roundUpTo(Math.max(0, needFluid - mixFluid - haveWater), 50);
  let shortMl = 0;
  let fillEverything = false;
  let rationAfterHours: number | undefined;
  if (mixFluid + haveWater + water > capacityMl) {
    water = Math.max(0, capacityMl - mixFluid - haveWater);
    fillEverything = true;
    shortMl = Math.max(0, needFluid - capacityMl);
    if (shortMl > 0 && rates.fluidMlPerH > 0) {
      rationAfterHours = Math.floor((capacityMl / rates.fluidMlPerH) * 2) / 2;
    }
  }
  const dryNote = args.sectionMiles <= 0
    ? 'until your next refill'
    : dryMiles + EPS < args.sectionMiles ? `longest dry stretch is ${fmtMi(dryMiles)}` : `next water is ${fmtMi(dryMiles)}`;
  const waterReason = fillEverything
    ? shortMl > 0
      ? `Fill everything. This is ${fmtL(shortMl)} short of the slow case. Ration after hour ${rationAfterHours}.`
      : `Fill everything, ${dryNote}`
    : dryNote;
  why.push(
    `Fluid: ${Math.round(rates.fluidMlPerH)} ml/h × ${fmtH(slowHours)}` +
      (dryFraction < 1 ? ` × ${Math.round(dryFraction * 100)}% (longest dry stretch)` : '') +
      ` = ${Math.round(needFluid)} ml. Capacity ${capacityMl} ml.` +
      (mixFluid > 0 ? ` ${Math.round(mixFluid)} ml is in drink mix.` : ''),
  );
  if (shortMl > 0) warnings.push(waterReason);

  const lines: TakeLine[] = foods
    .filter((f) => (take[f.id] ?? 0) > 0)
    .map((f) => ({
      foodId: f.id,
      name: f.name,
      servings: take[f.id],
      alreadyHave: have(f.id),
      reason: have(f.id) > 0 ? `you still have ${have(f.id)}` : '',
    }));

  const servingsTotal = foods.reduce((a, f) => a + (f.fluidMl > 0 ? 0 : have(f.id) + (take[f.id] ?? 0)), 0);
  if (capacity.foodServingsSoftLimit > 0 && servingsTotal > capacity.foodServingsSoftLimit) {
    warnings.push(
      `That's ${servingsTotal} food servings, over your pack limit of ${capacity.foodServingsSoftLimit}. Eat a real meal here to carry less.`,
    );
  }

  const sum = (k: 'carbsG' | 'sodiumMg' | 'fluidMl' | 'calories') =>
    foods.reduce((a, f) => a + (have(f.id) + (take[f.id] ?? 0)) * f[k], 0);

  // Everything the packed food gives, for the Why list.
  let pack = zeroNutrients();
  for (const f of foods) pack = addNutrients(pack, foodNutrients(f, have(f.id) + (take[f.id] ?? 0)));
  const macros = [`${Math.round(pack.calories)} kcal`, `${Math.round(pack.carbsG)} g carbs`];
  if (pack.fatG >= 1) macros.push(`${Math.round(pack.fatG)} g fat`);
  if (pack.proteinG >= 1) macros.push(`${Math.round(pack.proteinG)} g protein`);
  const extra = extraElectrolytes(pack);
  why.push(`Your food for this section: ${macros.join(', ')}, ${Math.round(pack.sodiumMg)} mg sodium${extra ? `, ${extra}` : ''}.`);

  return {
    pack,
    rates,
    slowHours,
    needed: { carbsG: needCarbs, fluidMl: needFluid, sodiumMg: needSodium },
    provided: {
      carbsG: sum('carbsG'),
      sodiumMg: sum('sodiumMg'),
      fluidMl: sum('fluidMl') + haveWater + water,
      calories: sum('calories'),
    },
    take: lines,
    water: {
      waterMl: water,
      neededMl: needFluid,
      capacityMl,
      shortMl,
      fillEverything,
      rationAfterHours,
      dryMiles,
      reason: waterReason,
    },
    warnings,
    why,
  };
}

/** Dose for one alarm interval, e.g. 80 g/h on 30 min = 40 g. */
export function alarmDose(ratePerHour: number, intervalMin: number, carriedOver = 0): number {
  return (ratePerHour * intervalMin) / 60 + carriedOver;
}

/** Servings of a food that best match a dose. Rounded to the nearest half, at least half a serving. */
export function servingsForDose(dose: number, perServing: number): number {
  if (perServing <= 0 || dose <= 0) return 0;
  return Math.max(0.5, Math.round((dose / perServing) * 2) / 2);
}

function fmtH(h: number): string {
  const totalMin = Math.round(h * 60);
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  return `${hh}h${String(mm).padStart(2, '0')}`;
}
function fmtMi(mi: number): string {
  return `${Math.round(mi * 10) / 10} mi`;
}
function fmtL(ml: number): string {
  return `${Math.round(ml / 100) / 10} L`;
}
