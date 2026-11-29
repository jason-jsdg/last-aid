// Display formatting. Internal units are imperial (mi, ft, °F) plus ml.

export type UnitSystem = 'imperial' | 'metric';

const MI_TO_KM = 1.609344;
const FT_TO_M = 0.3048;
const ML_PER_OZ = 29.5735;

export function fmtDist(mi: number, u: UnitSystem, digits = 1): string {
  const v = u === 'metric' ? mi * MI_TO_KM : mi;
  return `${v.toFixed(digits)} ${u === 'metric' ? 'km' : 'mi'}`;
}

export function fmtElev(ft: number, u: UnitSystem): string {
  const v = Math.round(u === 'metric' ? ft * FT_TO_M : ft);
  return `${v.toLocaleString('en-US')} ${u === 'metric' ? 'm' : 'ft'}`;
}

export function fmtGain(ft: number, u: UnitSystem): string {
  return `+${fmtElev(ft, u)}`;
}

export function fmtTemp(f: number, u: UnitSystem): string {
  return u === 'metric' ? `${Math.round(((f - 32) * 5) / 9)}°C` : `${Math.round(f)}°F`;
}

/** Fluid: liters for big amounts; imperial adds ounces. */
export function fmtFluid(ml: number, u: UnitSystem): string {
  const base = ml >= 1000 ? `${(Math.round(ml / 100) / 10).toFixed(1)} L` : `${Math.round(ml)} ml`;
  return u === 'imperial' ? `${base} (${Math.round(ml / ML_PER_OZ)} oz)` : base;
}

export function speakFluid(ml: number): string {
  if (ml >= 1000) return `${Math.round(ml / 100) / 10} liters`;
  return `${Math.round(ml)} milliliters`;
}

export function speakDist(mi: number, u: UnitSystem): string {
  const v = u === 'metric' ? mi * MI_TO_KM : mi;
  return `${Math.round(v * 10) / 10} ${u === 'metric' ? 'kilometers' : 'miles'}`;
}

export function speakElev(ft: number, u: UnitSystem): string {
  const v = Math.round((u === 'metric' ? ft * FT_TO_M : ft) / 10) * 10;
  return `${v} ${u === 'metric' ? 'meters' : 'feet'}`;
}

export const toKm = (mi: number) => mi * MI_TO_KM;
export const fromKm = (km: number) => km / MI_TO_KM;
export const toM = (ft: number) => ft * FT_TO_M;
export const fromM = (m: number) => m / FT_TO_M;
export const toC = (f: number) => ((f - 32) * 5) / 9;
export const fromC = (c: number) => (c * 9) / 5 + 32;

/** "Gel" → "Gels", "Tailwind bottle" → "Tailwind bottles", "Salt caps" stays. */
export function pluralName(name: string): string {
  if (/s$/i.test(name)) return name;
  if (/[^aeiou]y$/i.test(name)) return name.slice(0, -1) + 'ies';
  if (/(ch|sh|x)$/i.test(name)) return name + 'es';
  return name + 's';
}

export function countOf(n: number, name: string): string {
  if (n === 0.5) return `half a ${name}`;
  return `${n % 1 === 0 ? n : n.toFixed(1)} ${n === 1 ? name : pluralName(name)}`;
}
