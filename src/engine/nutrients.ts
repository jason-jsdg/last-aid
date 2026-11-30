// Every nutrient a food can carry, in one place, so totals, the card and the
// review pick up new ones automatically.

import type { FoodItem } from './types';

export type NutrientKey =
  | 'calories'
  | 'carbsG'
  | 'fatG'
  | 'proteinG'
  | 'sodiumMg'
  | 'potassiumMg'
  | 'calciumMg'
  | 'chlorideMg'
  | 'magnesiumMg'
  | 'fluidMl';

export type Nutrients = Record<NutrientKey, number>;

export const NUTRIENTS: { key: NutrientKey; label: string; unit: string; group: 'energy' | 'macros' | 'electrolytes' | 'fluid' }[] = [
  { key: 'calories', label: 'Calories', unit: 'kcal', group: 'energy' },
  { key: 'carbsG', label: 'Carbs', unit: 'g', group: 'macros' },
  { key: 'fatG', label: 'Fat', unit: 'g', group: 'macros' },
  { key: 'proteinG', label: 'Protein', unit: 'g', group: 'macros' },
  { key: 'sodiumMg', label: 'Sodium', unit: 'mg', group: 'electrolytes' },
  { key: 'potassiumMg', label: 'Potassium', unit: 'mg', group: 'electrolytes' },
  { key: 'calciumMg', label: 'Calcium', unit: 'mg', group: 'electrolytes' },
  { key: 'chlorideMg', label: 'Chloride', unit: 'mg', group: 'electrolytes' },
  { key: 'magnesiumMg', label: 'Magnesium', unit: 'mg', group: 'electrolytes' },
  { key: 'fluidMl', label: 'Fluid', unit: 'ml', group: 'fluid' },
];

export const zeroNutrients = (): Nutrients => Object.fromEntries(NUTRIENTS.map((n) => [n.key, 0])) as Nutrients;

export function foodNutrients(f: FoodItem | undefined, qty = 1): Nutrients {
  const out = zeroNutrients();
  if (!f) return out;
  for (const n of NUTRIENTS) out[n.key] = ((f[n.key as keyof FoodItem] as number | undefined) ?? 0) * qty;
  return out;
}

export function addNutrients(a: Nutrients, b: Nutrients): Nutrients {
  const out = { ...a };
  for (const n of NUTRIENTS) out[n.key] += b[n.key];
  return out;
}

/** Calories from macros: 4 per g of carbs and protein, 9 per g of fat. */
export function caloriesFromMacros(f: Pick<FoodItem, 'carbsG' | 'fatG' | 'proteinG'>): number {
  return Math.round(f.carbsG * 4 + (f.fatG ?? 0) * 9 + (f.proteinG ?? 0) * 4);
}

/** Electrolytes other than sodium that are above zero, e.g. "120 mg potassium, 40 mg magnesium". */
export function extraElectrolytes(n: Nutrients): string {
  return NUTRIENTS.filter((x) => x.group === 'electrolytes' && x.key !== 'sodiumMg' && n[x.key] >= 1)
    .map((x) => `${Math.round(n[x.key])} ${x.unit} ${x.label.toLowerCase()}`)
    .join(', ');
}
