import type { Race } from '../../engine/types';
import { download } from '../../state/device';
import { useStore } from '../../state/store';
import { Field, NumInput, Section, Toggle } from '../kit';
import { go } from '../router';

export function SettingsTab({ race }: { race: Race }) {
  const update = useStore((s) => s.update);
  const resetRaceLog = useStore((s) => s.resetRaceLog);
  const p = race.prediction;
  const setP = (x: Partial<Race['prediction']>) => update(race.id, (r) => ({ ...r, prediction: { ...r.prediction, ...x } }));

  return (
    <>
      <Section title="Units">
        <div className="row gap">
          {(['imperial', 'metric'] as const).map((s) => (
            <button key={s} className={`btn ${race.units.system === s ? 'btn-primary' : ''}`} aria-pressed={race.units.system === s} onClick={() => update(race.id, (r) => ({ ...r, units: { system: s } }))}>
              {s === 'imperial' ? 'Miles, feet, °F' : 'Kilometers, meters, °C'}
            </button>
          ))}
        </div>
        <p className="muted small">Mile markers and fluid stay labeled the way you enter them. Fluid is in ml either way.</p>
      </Section>

      <Section title="Prediction">
        <div className="grid3">
          <Field label="Climb that equals one flat mile (ft)" hint="528 ft ≈ 100 m of climbing per km">
            <NumInput value={p.ftPerEffortMile} digits={0} onChange={(v) => v && setP({ ftPerEffortMile: v })} />
          </Field>
          <Field label="Descent that equals one flat mile (ft)" hint="0 ignores descent">
            <NumInput value={p.descentFtPerEffortMile} digits={0} onChange={(v) => setP({ descentFtPerEffortMile: v ?? 0 })} />
          </Field>
          <Field label="Night slowdown (%)">
            <NumInput value={p.nightFactor * 100} digits={1} onChange={(v) => setP({ nightFactor: (v ?? 0) / 100 })} />
          </Field>
          <Field label="Fast multiplier">
            <NumInput value={p.fastMultiplier} digits={2} onChange={(v) => v && setP({ fastMultiplier: v })} />
          </Field>
          <Field label="Slow multiplier" hint="Supplies are sized for this">
            <NumInput value={p.slowMultiplier} digits={2} onChange={(v) => v && setP({ slowMultiplier: v })} />
          </Field>
          <Field label="Warn when cutoff margin under (min)">
            <NumInput value={p.cutoffWarnMin} digits={0} onChange={(v) => setP({ cutoffWarnMin: v ?? 0 })} />
          </Field>
          <Field label="Recent-section weights" hint="Most recent first">
            <input
              defaultValue={p.weights.join(', ')}
              onBlur={(e) => {
                const w = e.target.value.split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
                if (w.length) setP({ weights: w });
              }}
            />
          </Field>
          <Field label="Sections before trusting actual pace fully">
            <NumInput value={p.fullConfidenceSections} digits={0} onChange={(v) => v && setP({ fullConfidenceSections: Math.max(1, Math.round(v)) })} />
          </Field>
        </div>
      </Section>

      <Section title="GPS auto-arrival (optional)">
        <Toggle
          checked={!!race.geofence?.enabled}
          onChange={(v) => update(race.id, (r) => ({ ...r, geofence: { radiusM: r.geofence?.radiusM ?? 150, enabled: v } }))}
          label="Log arrival automatically when GPS puts me near the next aid station"
        />
        <Field label="Radius (m)">
          <NumInput value={race.geofence?.radiusM ?? 150} digits={0} onChange={(v) => v && update(race.id, (r) => ({ ...r, geofence: { enabled: !!r.geofence?.enabled, radiusM: v } }))} />
        </Field>
        <p className="muted small">GPS works without cell signal but uses battery, and only runs while Last Aid is open. Manual taps stay the main method.</p>
      </Section>

      <Section title="Data">
        <div className="row gap wrap">
          <button className="btn" onClick={() => download(`${race.name.replace(/\W+/g, '-')}-plan.json`, JSON.stringify({ ...race, stationLogs: [], intake: [], notes: [] }, null, 2))}>
            Export plan (JSON)
          </button>
          <ImportPlan raceId={race.id} />
          <button
            className="btn btn-danger"
            onClick={() => {
              if (confirm('Clear all arrivals, departures and intake for this race? Use this after a training run test.')) resetRaceLog(race.id);
            }}
          >
            Clear race log
          </button>
          <button className="btn" onClick={() => go(`/race/${race.id}/post`)}>
            Post-race review
          </button>
        </div>
      </Section>
    </>
  );
}

function ImportPlan({ raceId }: { raceId: string }) {
  const update = useStore((s) => s.update);
  return (
    <label className="btn file-btn">
      Import plan (JSON)
      <input
        type="file"
        accept="application/json,.json"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            const data = JSON.parse(await f.text());
            if (!data || !Array.isArray(data.stations)) throw new Error('Not a Last Aid plan');
            if (!confirm('Replace this race plan with the file? The race log is kept.')) return;
            update(raceId, (r) => ({ ...r, ...data, id: r.id, stationLogs: r.stationLogs, intake: r.intake, notes: r.notes }));
          } catch (err) {
            alert(err instanceof Error ? err.message : String(err));
          }
        }}
      />
    </label>
  );
}
