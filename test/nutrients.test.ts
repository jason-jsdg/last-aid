import { describe, expect, it } from 'vitest';
import { caloriesFromMacros, extraElectrolytes, foodNutrients } from '../src/engine/nutrients';
import { fuelingSummary, nutrientsOf, sortedStations } from '../src/engine/race';
import { planSupplies } from '../src/engine/supply';
import { createLongRun } from '../src/engine/longrun';
import type { FoodItem } from '../src/engine/types';

const drink: FoodItem = {
  id: 'mix', name: 'Electrolyte mix', serving: '500 ml bottle', calories: 80, carbsG: 20, fatG: 0, proteinG: 0,
  sodiumMg: 500, potassiumMg: 200, calciumMg: 50, chlorideMg: 700, magnesiumMg: 40, fluidMl: 500,
  carbShare: 1, sodiumSupplement: false, aliases: [], quickLog: true,
};
const bar: FoodItem = { id: 'bar', name: 'Bar', calories: 0, carbsG: 30, fatG: 8, proteinG: 6, sodiumMg: 150, fluidMl: 0, carbShare: 1, sodiumSupplement: false, aliases: [], quickLog: true };

describe('nutrients', () => {
  it('works out calories from macros', () => {
    expect(caloriesFromMacros(bar)).toBe(30 * 4 + 8 * 9 + 6 * 4);
  });
  it('scales every nutrient by servings, missing ones count as zero', () => {
    const n = foodNutrients(drink, 2);
    expect(n).toMatchObject({ potassiumMg: 400, magnesiumMg: 80, chlorideMg: 1400, fluidMl: 1000 });
    expect(foodNutrients(bar).potassiumMg).toBe(0);
    expect(extraElectrolytes(foodNutrients(drink))).toBe('200 mg potassium, 50 mg calcium, 700 mg chloride, 40 mg magnesium');
  });
  it('an alarm entry keeps its dose and still counts the food’s other nutrients', () => {
    const n = nutrientsOf({ id: 'x', time: 0, foodItemId: 'mix', quantity: 1, source: 'alarm', status: 'done', alarmKind: 'carbs', carbsG: 25 }, [drink]);
    expect(n.carbsG).toBe(25);
    expect(n.potassiumMg).toBe(200);
  });
  it('the card’s Why lists what the packed food gives', () => {
    const p = planSupplies({
      targets: { carbsGPerH: 60, fluidMlPerH: 500, sodiumMgPerH: 500, bands: [] },
      slowMin: 120, sectionMiles: 10, foods: [drink, bar], carrying: { items: {}, waterMl: 0 },
      capacity: { fluidMl: 2000, foodServingsSoftLimit: 20, description: '' },
    });
    expect(p.pack.potassiumMg).toBeGreaterThan(0);
    expect(p.why.join(' ')).toMatch(/Your food for this section: .*g fat, .*g protein, .*mg potassium.*mg magnesium/);
  });
  it('review totals include every nutrient per hour', () => {
    const start = Date.UTC(2026, 4, 2, 13);
    const r = createLongRun({ start, durationMin: 120 });
    r.foods = [drink, bar];
    const st = sortedStations(r);
    r.stationLogs.push({ stationId: st[0].id, arrivedAt: start, departedAt: start, source: 'tap' });
    r.stationLogs.push({ stationId: st[st.length - 1].id, arrivedAt: start + 2 * 3_600_000, source: 'tap' });
    r.intake.push({ id: 'a', time: start + 60_000, foodItemId: 'mix', quantity: 2, source: 'button', status: 'done' });
    r.intake.push({ id: 'b', time: start + 120_000, foodItemId: 'bar', quantity: 1, source: 'voice', status: 'done' });
    const f = fuelingSummary(r, start + 3 * 3_600_000)!;
    expect(f.perHour.potassiumMg).toBeCloseTo(200, 6);
    expect(f.perHour.fatG).toBeCloseTo(4, 6);
    expect(f.total.magnesiumMg).toBe(80);
  });
});
