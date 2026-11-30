import { useState } from 'react';
import { uid } from '../../engine/defaults';
import { caloriesFromMacros, extraElectrolytes, foodNutrients, NUTRIENTS, type NutrientKey } from '../../engine/nutrients';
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

      <FoodList race={race} setFood={setFood} />
    </>
  );
}


function blankFood(): FoodItem {
  return { id: uid('food'), name: 'New food', serving: '1 serving', calories: 0, carbsG: 0, sodiumMg: 0, fluidMl: 0, carbShare: 1, sodiumSupplement: false, aliases: [], quickLog: true };
}

/** One line per food: what a serving gives at a glance. */
function foodSummary(f: FoodItem): string {
  const parts = [`${Math.round(f.calories)} kcal`, `${f.carbsG} g carbs`];
  if (f.fatG) parts.push(`${f.fatG} g fat`);
  if (f.proteinG) parts.push(`${f.proteinG} g protein`);
  if (f.sodiumMg) parts.push(`${f.sodiumMg} mg sodium`);
  const extra = extraElectrolytes(foodNutrients(f));
  if (extra) parts.push(extra);
  if (f.fluidMl) parts.push(`${f.fluidMl} ml`);
  return parts.join(' · ');
}

export function FoodList({ race, setFood }: { race: Race; setFood: (id: string, p: Partial<FoodItem>) => void }) {
  const update = useStore((s) => s.update);
  const [open, setOpen] = useState<string>();
  return (
    <Section
      title="My food"
      actions={
        <button
          className="btn btn-sm btn-primary"
          onClick={() => {
            const f = blankFood();
            update(race.id, (r) => ({ ...r, foods: [...r.foods, f] }));
            setOpen(f.id);
          }}
        >
          + Add food
        </button>
      }
    >
      <p className="muted small">Tap a food to edit it. Enter what one serving has, from the label. Leave anything you don&rsquo;t know empty.</p>
      <ul className="food-rows">
        {race.foods.map((f) => (
          <li key={f.id} className={open === f.id ? 'open' : ''}>
            <button className="food-row" onClick={() => setOpen(open === f.id ? undefined : f.id)} aria-expanded={open === f.id}>
              <span>
                <b>{f.name}</b>
                {f.serving && <span className="muted"> · {f.serving}</span>}
              </span>
              <span className="muted small">{foodSummary(f)}</span>
            </button>
            {open === f.id && <FoodEditor food={f} onChange={(p) => setFood(f.id, p)} onDelete={() => confirm(`Remove ${f.name}?`) && update(race.id, (r) => ({ ...r, foods: r.foods.filter((x) => x.id !== f.id) }))} />}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function FoodEditor({ food: f, onChange, onDelete }: { food: FoodItem; onChange: (p: Partial<FoodItem>) => void; onDelete: () => void }) {
  const num = (key: NutrientKey) => (
    <NumInput
      ariaLabel={NUTRIENTS.find((n) => n.key === key)!.label}
      value={f[key as keyof FoodItem] as number | undefined}
      digits={1}
      onChange={(v) => onChange({ [key]: key === 'calories' || key === 'carbsG' || key === 'sodiumMg' || key === 'fluidMl' ? (v ?? 0) : v } as Partial<FoodItem>)}
    />
  );
  const group = (g: 'macros' | 'electrolytes') =>
    NUTRIENTS.filter((n) => n.group === g).map((n) => (
      <Field key={n.key} label={`${n.label} (${n.unit})`}>
        {num(n.key)}
      </Field>
    ));
  const fromMacros = caloriesFromMacros(f);
  return (
    <div className="food-editor">
      <div className="grid2">
        <Field label="Name">
          <input value={f.name} onChange={(e) => onChange({ name: e.target.value })} />
        </Field>
        <Field label="One serving is" hint="e.g. 1 packet, 2 chews, 500 ml bottle">
          <input value={f.serving ?? ''} onChange={(e) => onChange({ serving: e.target.value })} />
        </Field>
      </div>
      <h3>Energy and macros</h3>
      <div className="grid4">
        <Field label="Calories (kcal)" hint={fromMacros && Math.round(f.calories) !== fromMacros ? <button className="link" onClick={() => onChange({ calories: fromMacros })}>Use {fromMacros} from macros</button> : undefined}>
          {num('calories')}
        </Field>
        {group('macros')}
      </div>
      <h3>Electrolytes</h3>
      <div className="grid4">{group('electrolytes')}</div>
      <h3>Fluid</h3>
      <div className="grid4">
        <Field label="Fluid (ml)" hint="Only for drinks, e.g. a mixed bottle">
          {num('fluidMl')}
        </Field>
      </div>
      <h3>How Last Aid uses it</h3>
      <Toggle checked={f.carbShare > 0} onChange={(v) => onChange({ carbShare: v ? 1 : 0 })} label="Pack it for carbs (on for new foods; off for salt caps and water)" />
      {f.carbShare > 0 && (
        <Field label="Share of carbs" hint="Relative to your other carb foods: 3 for a main gel, 1 for a drink mix.">
          <NumInput value={f.carbShare} digits={1} onChange={(v) => onChange({ carbShare: Math.max(0.1, v ?? 1) })} />
        </Field>
      )}
      <Toggle checked={f.sodiumSupplement} onChange={(v) => onChange({ sodiumSupplement: v })} label="Use it to top up sodium (salt caps, electrolyte tabs)" />
      <Toggle checked={f.quickLog} onChange={(v) => onChange({ quickLog: v })} label="Show as a Quick log button" />
      <Field label="Spoken names" hint="Other words you say for it, for voice logging. Separate with commas.">
        <input defaultValue={f.aliases.join(', ')} onBlur={(e) => onChange({ aliases: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
      </Field>
      <button className="btn btn-sm btn-danger" onClick={onDelete}>
        Remove {f.name}
      </button>
    </div>
  );
}
