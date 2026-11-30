import { uid } from '../../engine/defaults';
import type { FoodItem, Race, TempBand } from '../../engine/types';
import { fmtFluid, fmtTemp } from '../../engine/units';
import { useStore } from '../../state/store';
import { Field, NumInput, Section, TempInput, tempUnit, Toggle } from '../kit';

export function FoodTab({ race }: { race: Race }) {
  const update = useStore((s) => s.update);
  const u = race.units.system;
  const setFood = (id: string, p: Partial<FoodItem>) => update(race.id, (r) => ({ ...r, foods: r.foods.map((f) => (f.id === id ? { ...f, ...p } : f)) }));
  const setTargets = (p: Partial<Race['targets']>) => update(race.id, (r) => ({ ...r, targets: { ...r.targets, ...p } }));
  const setBand = (i: number, p: Partial<TempBand>) => setTargets({ bands: race.targets.bands.map((b, j) => (j === i ? { ...b, ...p } : b)) });
  const setCap = (p: Partial<Race['capacity']>) => update(race.id, (r) => ({ ...r, capacity: { ...r.capacity, ...p } }));

  return (
    <>
      <Section title="Hourly targets">
        <p className="muted">Your numbers. Last Aid does the math but doesn&rsquo;t give nutrition advice.</p>
        <div className="grid3">
          <Field label="Carbs (g/h)">
            <NumInput value={race.targets.carbsGPerH} digits={0} onChange={(v) => setTargets({ carbsGPerH: v ?? 0 })} />
          </Field>
          <Field label="Fluid (ml/h)" hint={fmtFluid(race.targets.fluidMlPerH, u)}>
            <NumInput value={race.targets.fluidMlPerH} digits={0} onChange={(v) => setTargets({ fluidMlPerH: v ?? 0 })} />
          </Field>
          <Field label="Sodium (mg/h)">
            <NumInput value={race.targets.sodiumMgPerH} digits={0} onChange={(v) => setTargets({ sodiumMgPerH: v ?? 0 })} />
          </Field>
        </div>
        <h3>Temperature bands</h3>
        {race.conditions?.auto && (
          <p className="warn-text small">Not used right now: automatic condition adjustments are on (Guided setup, step 3). Bands apply only when those are off.</p>
        )}
        <p className="muted small">When the forecast high in a section reaches a band, its rates replace the ones above. Leave a rate empty to keep the base rate.</p>
        {race.targets.bands.map((b, i) => (
          <div key={i} className="grid4 band">
            <Field label={`At or above (${tempUnit(u)})`}>
              <TempInput units={u} value={b.aboveF} onChange={(v) => v !== undefined && setBand(i, { aboveF: v })} />
            </Field>
            <Field label="Carbs (g/h)">
              <NumInput value={b.carbsGPerH} digits={0} onChange={(v) => setBand(i, { carbsGPerH: v })} />
            </Field>
            <Field label="Fluid (ml/h)">
              <NumInput value={b.fluidMlPerH} digits={0} onChange={(v) => setBand(i, { fluidMlPerH: v })} />
            </Field>
            <Field label="Sodium (mg/h)">
              <div className="row gap">
                <NumInput value={b.sodiumMgPerH} digits={0} onChange={(v) => setBand(i, { sodiumMgPerH: v })} />
                <button className="btn btn-sm btn-danger" aria-label={`Remove band ${fmtTemp(b.aboveF, u)}`} onClick={() => setTargets({ bands: race.targets.bands.filter((_, j) => j !== i) })}>
                  ✕
                </button>
              </div>
            </Field>
          </div>
        ))}
        <button className="btn btn-sm" onClick={() => setTargets({ bands: [...race.targets.bands, { aboveF: 90 }] })}>
          + Add band
        </button>
      </Section>

      <Section title="Carry capacity">
        <div className="grid3">
          <Field label="Total fluid capacity (ml)" hint={fmtFluid(race.capacity.fluidMl, u)}>
            <NumInput value={race.capacity.fluidMl} digits={0} onChange={(v) => setCap({ fluidMl: v ?? 0 })} />
          </Field>
          <Field label="What it is">
            <input value={race.capacity.description} onChange={(e) => setCap({ description: e.target.value })} />
          </Field>
          <Field label="Food servings that fit (soft limit)">
            <NumInput value={race.capacity.foodServingsSoftLimit} digits={0} onChange={(v) => setCap({ foodServingsSoftLimit: v ?? 0 })} />
          </Field>
        </div>
      </Section>

      <Section
        title="My food"
        actions={
          <button
            className="btn btn-sm btn-primary"
            onClick={() =>
              update(race.id, (r) => ({
                ...r,
                foods: [...r.foods, { id: uid('food'), name: 'New item', calories: 0, carbsG: 0, sodiumMg: 0, fluidMl: 0, carbShare: 0, sodiumSupplement: false, aliases: [], quickLog: true }],
              }))
            }
          >
            + Add food
          </button>
        }
      >
        <p className="muted small">
          <b>Carb share</b> sets how the carb need is split across items when packing. Gel 3 and Tailwind 1 means about three quarters of carbs from gels.
          Items with 0 are not auto-packed but count if they are left in your pack. A <b>sodium supplement</b> tops up whatever sodium the other items
          don&rsquo;t cover. Fluid per serving counts toward your carry capacity.
        </p>
        <div className="food-list">
          {race.foods.map((f) => (
            <div key={f.id} className="food-edit">
              <div className="station-row">
                <input className="grow" aria-label="Food name" value={f.name} onChange={(e) => setFood(f.id, { name: e.target.value })} />
                <button className="btn btn-sm btn-danger" aria-label={`Remove ${f.name}`} onClick={() => confirm(`Remove ${f.name}?`) && update(race.id, (r) => ({ ...r, foods: r.foods.filter((x) => x.id !== f.id) }))}>
                  ✕
                </button>
              </div>
              <div className="grid6">
                <Field label="Calories">
                  <NumInput value={f.calories} digits={0} onChange={(v) => setFood(f.id, { calories: v ?? 0 })} />
                </Field>
                <Field label="Carbs (g)">
                  <NumInput value={f.carbsG} digits={1} onChange={(v) => setFood(f.id, { carbsG: v ?? 0 })} />
                </Field>
                <Field label="Sodium (mg)">
                  <NumInput value={f.sodiumMg} digits={0} onChange={(v) => setFood(f.id, { sodiumMg: v ?? 0 })} />
                </Field>
                <Field label="Fluid (ml)">
                  <NumInput value={f.fluidMl} digits={0} onChange={(v) => setFood(f.id, { fluidMl: v ?? 0 })} />
                </Field>
                <Field label="Carb share">
                  <NumInput value={f.carbShare} digits={1} onChange={(v) => setFood(f.id, { carbShare: Math.max(0, v ?? 0) })} />
                </Field>
                <Field label="Spoken names" hint="For voice logging">
                  <input
                    defaultValue={f.aliases.join(', ')}
                    onBlur={(e) => setFood(f.id, { aliases: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })}
                  />
                </Field>
              </div>
              <div className="row wrap gap">
                <Toggle checked={f.sodiumSupplement} onChange={(v) => setFood(f.id, { sodiumSupplement: v })} label="Sodium supplement" />
                <Toggle checked={f.quickLog} onChange={(v) => setFood(f.id, { quickLog: v })} label="Quick-log button" />
              </div>
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}
