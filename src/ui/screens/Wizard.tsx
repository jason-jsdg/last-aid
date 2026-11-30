// Guided setup (Nov 30, 2026): four short steps instead of pages of fields.
// The runner gives the course, start, one pacing input and their normal fuel
// rates plus a short condition profile; Last Aid fills in everything else.

import { useMemo, useState } from 'react';
import { DEFAULT_CONDITIONS } from '../../engine/conditions';
import { DISTANCE_PRESETS, fitPaceModel, paceToPoint } from '../../engine/pacing';
import { buildCard, goalPlan, sortedStations } from '../../engine/race';
import { importGpx, quickCourse } from '../../engine/setup';
import { formatDayClock, formatDuration } from '../../engine/time';
import type { ConditionSettings, PacePoint, PacingInput, Race } from '../../engine/types';
import { fmtDist, fmtElev, fmtGain } from '../../engine/units';
import { useRace, useStore } from '../../state/store';
import { DateTimeInput, Field, HMMInput, NumInput, Toggle } from '../kit';
import { go } from '../router';

const STEPS = ['Course', 'Start and pace', 'Fuel', 'Your plan'];

export function Wizard({ raceId, step }: { raceId: string; step: number }) {
  const race = useRace(raceId)!;
  const s = Math.min(Math.max(1, step), STEPS.length);
  const st = sortedStations(race);
  const canNext = s !== 1 || st.length >= 2;
  const goStep = (n: number) => go(`/race/${raceId}/wizard/${n}`);

  return (
    <main className="page wizard">
      <header className="top">
        <div className="grow">
          <p className="sub">
            Step {s} of {STEPS.length}
          </p>
          <h1>{STEPS[s - 1]}</h1>
        </div>
      </header>
      <div className="steps" aria-hidden>
        {STEPS.map((_, i) => (
          <span key={i} className={i < s ? 'on' : ''} />
        ))}
      </div>

      {s === 1 && <CourseStep race={race} />}
      {s === 2 && <PaceStep race={race} />}
      {s === 3 && <FuelStep race={race} />}
      {s === 4 && <PlanStep race={race} />}

      <div className="wizard-nav">
        <button className="btn btn-lg" onClick={() => (s === 1 ? go('/') : goStep(s - 1))}>
          {s === 1 ? 'Cancel' : '‹ Back'}
        </button>
        {s < STEPS.length ? (
          <button className="btn btn-lg btn-primary" disabled={!canNext} onClick={() => goStep(s + 1)}>
            Next ›
          </button>
        ) : (
          <button
            className="btn btn-lg btn-primary"
            onClick={() => {
              useStore.getState().update(raceId, (r) => ({ ...r, setupDone: true }));
              go(`/race/${raceId}/setup/course`);
            }}
          >
            Done
          </button>
        )}
      </div>
    </main>
  );
}

// ---------- Step 1: course ----------
function CourseStep({ race }: { race: Race }) {
  const update = useStore((s) => s.update);
  const u = race.units.system;
  const st = sortedStations(race);
  const [msg, setMsg] = useState<string>();
  const [manual, setManual] = useState(!race.profile && st.length >= 2);
  const [dist, setDist] = useState<number | undefined>(st.length >= 2 ? st[st.length - 1].mile : undefined);
  const [gain, setGain] = useState<number | undefined>();
  const [aid, setAid] = useState(st.slice(1, -1).map((x) => x.mile).join(', '));
  const totalGain = race.sections.reduce((a, s) => a + (s.gainOverrideFt ?? s.gainFt), 0);

  const applyManual = (d = dist, g = gain, a = aid) => {
    if (!d || d <= 0) return;
    const miles = a.split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n));
    update(race.id, (r) => quickCourse(r, d, g ?? 0, miles));
  };

  return (
    <section className="panel">
      <Field label="Race name">
        <input value={race.name} onChange={(e) => update(race.id, (r) => ({ ...r, name: e.target.value }))} />
      </Field>
      {!manual ? (
        <>
          <p className="muted">Import the course GPX. Aid stations come from its waypoints, and climbing is worked out for every section.</p>
          <label className="btn btn-lg btn-primary file-btn full">
            {race.profile ? 'Import a different GPX' : 'Import course GPX'}
            <input
              type="file"
              accept=".gpx,application/gpx+xml,application/xml,text/xml"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  const res = importGpx(race, await f.text(), { stationsFromWaypoints: true });
                  update(race.id, () => res.race);
                  setMsg(res.waypointCount ? '' : 'No aid stations in this GPX. Add their miles below.');
                  if (!res.waypointCount) setManual(true);
                } catch (err) {
                  setMsg(err instanceof Error ? err.message : String(err));
                }
              }}
            />
          </label>
          <button className="btn btn-ghost full" onClick={() => setManual(true)}>
            No GPX? Enter distance and aid stations instead
          </button>
        </>
      ) : (
        <>
          <div className="grid2">
            <Field label={`Distance (${u === 'metric' ? 'km' : 'mi'})`}>
              <NumInput value={dist} digits={1} toDisplay={u === 'metric' ? (x) => x * 1.609344 : undefined} fromDisplay={u === 'metric' ? (x) => x / 1.609344 : undefined} onChange={(v) => (setDist(v), applyManual(v))} />
            </Field>
            <Field label={`Total climbing (${u === 'metric' ? 'm' : 'ft'})`}>
              <NumInput value={gain} digits={0} toDisplay={u === 'metric' ? (x) => x * 0.3048 : undefined} fromDisplay={u === 'metric' ? (x) => x / 0.3048 : undefined} onChange={(v) => (setGain(v), applyManual(dist, v))} />
            </Field>
          </div>
          <Field label="Aid stations at mile" hint="Separate with commas, e.g. 9.6, 21.3, 31.8">
            <input inputMode="decimal" value={aid} onChange={(e) => setAid(e.target.value)} onBlur={() => applyManual()} />
          </Field>
          {!race.profile && (
            <button className="btn btn-ghost full" onClick={() => setManual(false)}>
              Use a GPX instead
            </button>
          )}
        </>
      )}
      {msg && <p className="warn-text">{msg}</p>}
      {st.length >= 2 && (
        <div className="stats">
          <div>
            <b>{fmtDist(st[st.length - 1].mile, u)}</b>
            <span>distance</span>
          </div>
          <div>
            <b>{fmtGain(totalGain, u)}</b>
            <span>climbing</span>
          </div>
          <div>
            <b>{st.length - 2}</b>
            <span>aid stations</span>
          </div>
        </div>
      )}
      {st.length >= 2 && (
        <p className="muted small">
          {st.map((x) => x.name.replace(/^(Start|Finish): /, '')).join(' · ')}. Fine-tune names, types and cutoffs later under Adjust.
        </p>
      )}
    </section>
  );
}

// ---------- Step 2: start and pace ----------
function PaceStep({ race }: { race: Race }) {
  const update = useStore((s) => s.update);
  const pacing: PacingInput = race.plan.pacing ?? { mode: 'goal', points: [] };
  const setPacing = (p: Partial<PacingInput>) => update(race.id, (r) => ({ ...r, plan: { ...r.plan, pacing: { ...pacing, ...p } } }));
  const setPoint = (i: number, p: Partial<PacePoint>) => setPacing({ points: pacing.points.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const plan = goalPlan(race);
  const finish = plan.stations[plan.stations.length - 1]?.plannedArrival;
  const model = fitPaceModel(pacing.points, race.prediction);

  return (
    <>
      <section className="panel">
        <Field label="Start" hint={`Times shown in ${race.timezone}. Change it under Adjust if the race is elsewhere.`}>
          <DateTimeInput value={race.start} tz={race.timezone} onChange={(v) => v && update(race.id, (r) => ({ ...r, start: v }))} />
        </Field>
      </section>
      <section className="panel">
        <h2>How fast?</h2>
        <div className="seg" role="tablist">
          {(
            [
              ['goal', 'Goal time'],
              ['results', 'Past results'],
              ['paces', 'My paces'],
            ] as const
          ).map(([m, label]) => (
            <button key={m} role="tab" aria-selected={pacing.mode === m} className={`btn ${pacing.mode === m ? 'btn-primary' : ''}`} onClick={() => setPacing({ mode: m })}>
              {label}
            </button>
          ))}
        </div>

        {pacing.mode === 'goal' && (
          <>
            <Field label="Goal finish (h:mm)" hint="Includes time at aid stations.">
              <HMMInput value={race.plan.goalFinishMin} onChange={(v) => update(race.id, (r) => ({ ...r, plan: { ...r.plan, goalFinishMin: v } }))} placeholder="e.g. 30:00" />
            </Field>
            <p className="muted small">Add a past result or two under the other tabs and Last Aid uses how much you really slow down. Otherwise it uses a typical ultra slowdown.</p>
          </>
        )}

        {pacing.mode !== 'goal' && (
          <>
            <p className="muted small">
              {pacing.mode === 'results'
                ? 'A few recent finishes. Times include aid station stops. More distances give a better slowdown estimate.'
                : 'Your typical pace at a few distances, in min per mile, including stops.'}
            </p>
            {pacing.points.map((p, i) => (
              <div key={i} className="point-row">
                <div className="row gap wrap">
                  {DISTANCE_PRESETS.map((d) => (
                    <button key={d.label} className={`btn btn-sm ${Math.abs(p.miles - d.miles) < 0.1 ? 'btn-primary' : ''}`} onClick={() => setPoint(i, { miles: d.miles, minutes: pacing.mode === 'paces' ? (p.minutes / p.miles) * d.miles : p.minutes })}>
                      {d.label}
                    </button>
                  ))}
                </div>
                <div className="grid3">
                  <Field label="Miles">
                    <NumInput value={p.miles} digits={1} onChange={(v) => v && setPoint(i, { miles: v, minutes: pacing.mode === 'paces' ? (p.minutes / p.miles) * v : p.minutes })} />
                  </Field>
                  {pacing.mode === 'results' ? (
                    <Field label="Finish (h:mm)">
                      <HMMInput value={p.minutes} onChange={(v) => v && setPoint(i, { minutes: v })} />
                    </Field>
                  ) : (
                    <Field label="Pace (min/mi)">
                      <NumInput value={p.minutes / p.miles} digits={2} onChange={(v) => v && setPoint(i, { minutes: paceToPoint(p.miles, v).minutes })} />
                    </Field>
                  )}
                  <Field label="Climbing (ft, optional)">
                    <div className="row gap">
                      <NumInput value={p.gainFt} digits={0} onChange={(v) => setPoint(i, { gainFt: v })} />
                      <button className="btn btn-sm btn-danger" aria-label="Remove" onClick={() => setPacing({ points: pacing.points.filter((_, j) => j !== i) })}>
                        ✕
                      </button>
                    </div>
                  </Field>
                </div>
              </div>
            ))}
            <button className="btn" onClick={() => setPacing({ points: [...pacing.points, pacing.mode === 'paces' ? paceToPoint(31.07, 11) : { miles: 31.07, minutes: 330 }] })}>
              + Add {pacing.mode === 'results' ? 'a result' : 'a pace'}
            </button>
          </>
        )}
      </section>

      {finish !== undefined && plan.hasGoal && (
        <section className="panel">
          <h2>Predicted</h2>
          <p className="big-line">
            Finish {formatDuration((finish - race.start) / 60000)}, {formatDayClock(finish, race.timezone)}
          </p>
          {model && (
            <p className="muted small">
              {model.source === 'fitted' ? `From your ${model.points} results you slow down by a factor of ${model.k.toFixed(2)} over distance.` : 'Using a typical ultra slowdown. Add another distance to tune it.'}
            </p>
          )}
        </section>
      )}
    </>
  );
}

// ---------- Step 3: fuel ----------
function FuelStep({ race }: { race: Race }) {
  const update = useStore((s) => s.update);
  const c: ConditionSettings = race.conditions ?? DEFAULT_CONDITIONS;
  const setC = (p: Partial<ConditionSettings>) => update(race.id, (r) => ({ ...r, conditions: { ...c, ...p } }));
  const setT = (p: Partial<Race['targets']>) => update(race.id, (r) => ({ ...r, targets: { ...r.targets, ...p } }));
  return (
    <>
      <section className="panel">
        <h2>Your normal rates</h2>
        <p className="muted small">Per hour, on a mild day (about 60°F). Your numbers; Last Aid adjusts from these.</p>
        <div className="grid3">
          <Field label="Carbs (g/h)">
            <NumInput value={race.targets.carbsGPerH} digits={0} onChange={(v) => setT({ carbsGPerH: v ?? 0 })} />
          </Field>
          <Field label="Fluid (ml/h)">
            <NumInput value={race.targets.fluidMlPerH} digits={0} onChange={(v) => setT({ fluidMlPerH: v ?? 0 })} />
          </Field>
          <Field label="Sodium (mg/h)">
            <NumInput value={race.targets.sodiumMgPerH} digits={0} onChange={(v) => setT({ sodiumMgPerH: v ?? 0 })} />
          </Field>
        </div>
      </section>
      <section className="panel">
        <h2>How you handle conditions</h2>
        <div className="field">
          <span className="field-label">How much you sweat</span>
          <div className="seg">
            {(['light', 'average', 'heavy'] as const).map((x) => (
              <button key={x} className={`btn ${c.sweat === x ? 'btn-primary' : ''}`} aria-pressed={c.sweat === x} onClick={() => setC({ sweat: x })}>
                {x[0].toUpperCase() + x.slice(1)}
              </button>
            ))}
          </div>
        </div>
        <Toggle checked={c.saltySweater} onChange={(v) => setC({ saltySweater: v })} label="Salty sweater (white streaks on clothes)" />
        <Toggle checked={c.heatSensitiveStomach} onChange={(v) => setC({ heatSensitiveStomach: v })} label="Stomach struggles with food in the heat" />
        <h3>Adjust my rates automatically for</h3>
        <Toggle checked={c.auto} onChange={(v) => setC({ auto: v })} label={<b>Conditions on each section</b>} />
        {c.auto && (
          <div className="toggles-indent">
            <Toggle checked={c.heat} onChange={(v) => setC({ heat: v })} label="Heat (more fluid and sodium)" />
            <Toggle checked={c.sun} onChange={(v) => setC({ sun: v })} label="Full sun" />
            <Toggle checked={c.humidity} onChange={(v) => setC({ humidity: v })} label="Humidity" />
            <Toggle checked={c.cold} onChange={(v) => setC({ cold: v })} label="Cold and night (less fluid, a little more carbs)" />
            <Toggle checked={c.altitude} onChange={(v) => setC({ altitude: v })} label="Altitude above 7,000 ft" />
            <Toggle checked={c.climbing} onChange={(v) => setC({ climbing: v })} label="Steep climbing" />
          </div>
        )}
        <p className="muted small">Estimates from rules of thumb, shown with the reason on every card. Not medical advice.</p>
      </section>
      <section className="panel">
        <h2>Your food</h2>
        <p>{race.foods.map((f) => f.name).join(' · ')}</p>
        <p className="muted small">Edit your food list any time under Adjust, Food + targets.</p>
      </section>
    </>
  );
}

// ---------- Step 4: plan ----------
function PlanStep({ race }: { race: Race }) {
  const plan = goalPlan(race);
  const st = sortedStations(race);
  const u = race.units.system;
  const rows = useMemo(
    () =>
      race.sections.map((sec, i) => {
        const p = plan.stations[i];
        const card = buildCard(race, i, p?.plannedDeparture ?? race.start);
        return { sec, i, card, arrive: plan.stations[i + 1]?.plannedArrival };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [race],
  );
  const finish = plan.stations[plan.stations.length - 1]?.plannedArrival;
  return (
    <>
      <section className="panel">
        <p className="big-line">
          {race.name}: {fmtDist(st[st.length - 1]?.mile ?? 0, u)}
          {finish !== undefined && plan.hasGoal ? `, about ${formatDuration((finish - race.start) / 60000)}` : ''}
        </p>
        {!st.some((x) => x.lat !== undefined) ? (
          <p className="warn-text small">No course location (no GPX), so night, headlamp and weather calls are off. Import a GPX under Adjust, Course to turn them on.</p>
        ) : (
          !race.forecasts.length && <p className="muted small">The forecast downloads by itself once the race is within about two weeks, and the cards update.</p>
        )}
      </section>
      <section className="panel">
        <h2>Section by section</h2>
        <ul className="plan-list">
          {rows.map(({ sec, i, card, arrive }) => (
            <li key={i}>
              <div className="row between">
                <b>{st[i + 1]?.name}</b>
                <span className="muted small">{arrive !== undefined ? formatDayClock(arrive, race.timezone) : ''}</span>
              </div>
              <div className="muted small">
                {fmtDist(sec.miles, u)}, {fmtGain(sec.gainOverrideFt ?? sec.gainFt, u)}
                {sec.highPointFt ? `, up to ${fmtElev(sec.highPointFt, u)}` : ''}
              </div>
              {card && (
                <div className="small">
                  {card.take.map((t) => t.text).join(' · ')}
                  {card.adjusted?.summary && <div className="cond">{card.adjusted.summary}</div>}
                  {card.gearLines.length > 0 && <div className="muted">{card.gearLines.map((g) => g.text).join(', ')}</div>}
                </div>
              )}
            </li>
          ))}
        </ul>
        <p className="muted small">Race day recalculates all of this from your actual pace as you go.</p>
      </section>
    </>
  );
}
