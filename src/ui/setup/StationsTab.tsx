import { sectionEffortMiles } from '../../engine/effort';
import { addStation, rebuild } from '../../engine/setup';
import { sortedStations } from '../../engine/race';
import type { AidStation, Race, Section as Sec, StationType } from '../../engine/types';
import { fmtDist, fmtElev, fmtGain } from '../../engine/units';
import { useStore } from '../../state/store';
import { DateTimeInput, DistInput, distUnit, ElevInput, elevUnit, Empty, Field, NumInput, Section } from '../kit';

export const TYPE_LABEL: Record<StationType, string> = {
  start: 'Start',
  water: 'Water only',
  full: 'Full aid',
  dropbag: 'Drop bag',
  sleep: 'Sleep station',
  finish: 'Finish',
};

export function StationsTab({ race }: { race: Race }) {
  const update = useStore((s) => s.update);
  const u = race.units.system;
  const st = sortedStations(race);

  const setStation = (id: string, patch: Partial<AidStation>, resnap = false) =>
    update(race.id, (r) =>
      rebuild({
        ...r,
        stations: r.stations.map((s) =>
          s.id === id ? { ...s, ...patch, ...(resnap && r.profile ? { lat: undefined, lon: undefined, elevationFt: undefined } : {}) } : s,
        ),
      }),
    );
  const setSection = (i: number, patch: Partial<Sec>) =>
    update(race.id, (r) => ({ ...r, sections: r.sections.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));

  return (
    <>
      <Section
        title="Aid stations"
        actions={
          <button
            className="btn btn-sm btn-primary"
            onClick={() => {
              const last = st[st.length - 1];
              update(race.id, (r) => addStation(r, { name: `Aid ${st.length}`, mile: last ? Math.round((last.mile + 10) * 10) / 10 : 0, type: st.length ? 'full' : 'start' }));
            }}
          >
            + Add station
          </button>
        }
      >
        {st.length === 0 && <Empty>No aid stations yet. Import a GPX with waypoints, or add them here. You need at least a start and a finish.</Empty>}
        <ol className="station-list">
          {st.map((s, i) => (
            <li key={s.id} className="station-edit">
              <div className="station-row">
                <span className="station-num">{i + 1}</span>
                <input className="grow" aria-label="Station name" value={s.name} onChange={(e) => setStation(s.id, { name: e.target.value })} />
                <button
                  className="btn btn-sm btn-danger"
                  aria-label={`Remove ${s.name}`}
                  onClick={() => confirm(`Remove ${s.name}?`) && update(race.id, (r) => rebuild({ ...r, stations: r.stations.filter((x) => x.id !== s.id) }))}
                >
                  ✕
                </button>
              </div>
              <div className="grid4">
                <Field label={`Mile marker (${distUnit(u)})`}>
                  <DistInput units={u} value={s.mile} onChange={(v) => v !== undefined && setStation(s.id, { mile: v }, true)} />
                </Field>
                <Field label="Type">
                  <select value={s.type} onChange={(e) => setStation(s.id, { type: e.target.value as StationType })}>
                    {Object.entries(TYPE_LABEL).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Cutoff">
                  <DateTimeInput value={s.cutoff} tz={race.timezone} onChange={(v) => setStation(s.id, { cutoff: v })} />
                </Field>
              </div>
              <details className="more">
                <summary>More: stop time, coordinates, elevation</summary>
                <div className="grid4">
                <Field label="Planned stop (min)" hint={`Default for ${TYPE_LABEL[s.type].toLowerCase()}: ${race.plan.stopMinByType[s.type]}`}>
                  <NumInput value={s.plannedStopMin} placeholder={String(race.plan.stopMinByType[s.type])} onChange={(v) => setStation(s.id, { plannedStopMin: v })} digits={0} />
                </Field>
                <Field label="Latitude">
                  <NumInput value={s.lat} digits={6} onChange={(v) => setStation(s.id, { lat: v })} />
                </Field>
                <Field label="Longitude">
                  <NumInput value={s.lon} digits={6} onChange={(v) => setStation(s.id, { lon: v })} />
                </Field>
                <Field label={`Elevation (${elevUnit(u)})`}>
                  <ElevInput units={u} value={s.elevationFt} onChange={(v) => setStation(s.id, { elevationFt: v })} />
                </Field>
                </div>
              </details>
              {i < st.length - 1 && race.sections[i] && (
                <SectionEditor race={race} index={i} section={race.sections[i]} onChange={(p) => setSection(i, p)} />
              )}
            </li>
          ))}
        </ol>
        {st.length > 0 && st.some((s) => s.lat === undefined) && (
          <p className="warn-text">Some stations have no coordinates. Sun times use coordinates, so darkness calls need them (from the GPX or typed here).</p>
        )}
      </Section>
    </>
  );
}

function SectionEditor({ race, index, section: s, onChange }: { race: Race; index: number; section: Sec; onChange: (p: Partial<Sec>) => void }) {
  const u = race.units.system;
  const em = sectionEffortMiles(s, race.prediction);
  return (
    <details className="section-edit">
      <summary>
        <span>
          Section {index + 1}: {fmtDist(s.miles, u)}, {fmtGain(s.gainOverrideFt ?? s.gainFt, u)}, -{fmtElev(s.lossOverrideFt ?? s.lossFt, u)}
          {s.highPointFt !== undefined || s.highPointOverrideFt !== undefined ? `, high ${fmtElev(s.highPointOverrideFt ?? s.highPointFt!, u)}` : ''}
        </span>
        <span className="muted"> · {em.toFixed(1)} effort-mi</span>
      </summary>
      <div className="grid4">
        <Field label={`Climb override (${elevUnit(u)})`} hint={race.profile ? `GPX: ${fmtElev(s.gainFt, u)}` : 'No GPX, type it here'}>
          <ElevInput units={u} value={s.gainOverrideFt} placeholder={String(Math.round(u === 'metric' ? s.gainFt * 0.3048 : s.gainFt))} onChange={(v) => onChange({ gainOverrideFt: v })} />
        </Field>
        <Field label={`Descent override (${elevUnit(u)})`}>
          <ElevInput units={u} value={s.lossOverrideFt} onChange={(v) => onChange({ lossOverrideFt: v })} />
        </Field>
        <Field label={`High point override (${elevUnit(u)})`}>
          <ElevInput units={u} value={s.highPointOverrideFt} onChange={(v) => onChange({ highPointOverrideFt: v })} />
        </Field>
        <Field label={`Water sources (${distUnit(u)} from section start)`} hint="Comma separated, e.g. 4.5, 9">
          <WaterSources race={race} value={s.waterSourcesMi} onChange={(v) => onChange({ waterSourcesMi: v })} />
        </Field>
      </div>
    </details>
  );
}

function WaterSources({ race, value, onChange }: { race: Race; value?: number[]; onChange: (v: number[] | undefined) => void }) {
  const metric = race.units.system === 'metric';
  const shown = (value ?? []).map((m) => (metric ? +(m * 1.609344).toFixed(1) : m)).join(', ');
  return (
    <input
      defaultValue={shown}
      inputMode="decimal"
      onBlur={(e) => {
        const list = e.target.value
          .split(/[,\s]+/)
          .map(Number)
          .filter((n) => Number.isFinite(n) && n > 0)
          .map((n) => (metric ? n / 1.609344 : n));
        onChange(list.length ? list : undefined);
      }}
    />
  );
}
