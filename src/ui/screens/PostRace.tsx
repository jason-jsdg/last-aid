import { useMemo, useRef, useState } from 'react';
import { Companion, Icons } from '../Companion';
import { resolveNote, TranscribeError, transcribeMessage } from '../../state/transcribe';
import { buildProfile } from '../../engine/course';
import { parseGpx } from '../../engine/gpx';
import { completedSections, fuelingSummary, goalPlan, logFor, nutrientsOf, sortedStations } from '../../engine/race';
import { fmtFluid } from '../../engine/units';
import { NUTRIENTS } from '../../engine/nutrients';
import { formatDayClock, formatDuration } from '../../engine/time';
import type { Race } from '../../engine/types';
import { download } from '../../state/device';
import { useRace, useStore } from '../../state/store';
import { Badge, Empty, Section } from '../kit';
import { go } from '../router';

interface TimelineEvent {
  time: number;
  kind: string;
  detail: string;
  mile?: number;
}

/** Course mile at a time, interpolated between logged station times. */
function mileAtTime(race: Race, t: number): number | undefined {
  const st = sortedStations(race);
  const pts: { t: number; mile: number }[] = [];
  for (const s of st) {
    const l = logFor(race, s.id);
    if (l?.arrivedAt !== undefined) pts.push({ t: l.arrivedAt, mile: s.mile });
    if (l?.departedAt !== undefined) pts.push({ t: l.departedAt, mile: s.mile });
  }
  pts.sort((a, b) => a.t - b.t);
  if (!pts.length || t < pts[0].t) return undefined;
  for (let i = 1; i < pts.length; i++) {
    if (t <= pts[i].t) {
      const a = pts[i - 1], b = pts[i];
      const f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
      return a.mile + (b.mile - a.mile) * f;
    }
  }
  return pts[pts.length - 1].mile;
}

export function buildTimeline(race: Race, trackMile?: (t: number) => number | undefined): TimelineEvent[] {
  const st = sortedStations(race);
  const ev: TimelineEvent[] = [];
  for (const s of st) {
    const l = logFor(race, s.id);
    if (!l) continue;
    if (l.arrivedAt !== undefined) ev.push({ time: l.arrivedAt, kind: 'arrive', detail: `${s.name}${l.source === 'geofence' ? ' (GPS)' : ''}` });
    for (const sl of l.sleeps ?? []) {
      ev.push({ time: sl.start, kind: 'sleep', detail: s.name });
      if (sl.end) ev.push({ time: sl.end, kind: 'wake', detail: `${s.name}, slept ${formatDuration((sl.end - sl.start) / 60000)}` });
    }
    if (l.departedAt !== undefined) ev.push({ time: l.departedAt, kind: 'depart', detail: s.name });
  }
  for (const i of race.intake) {
    const f = race.foods.find((x) => x.id === i.foodItemId);
    const what = i.alarmKind
      ? `${i.alarmKind} alarm${f && i.quantity ? `: ${i.quantity} ${f.name}` : ''}`
      : f
        ? `${i.quantity} ${f.name}`
        : i.waterMl
          ? `${i.waterMl} ml water`
          : 'intake';
    ev.push({ time: i.time, kind: i.status === 'skipped' ? 'skipped' : 'intake', detail: `${what} (${i.source})` });
  }
  for (const n of race.notes) {
    ev.push({ time: n.time, kind: n.kind, detail: n.text ?? (n.kind === 'feeling_bad' ? 'Feeling bad' : 'Voice note') });
  }
  ev.sort((a, b) => a.time - b.time);
  for (const e of ev) e.mile = trackMile?.(e.time) ?? mileAtTime(race, e.time);
  return ev;
}

function toCsv(race: Race, ev: TimelineEvent[]): string {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const rows = [['time_iso', 'local_time', 'mile', 'kind', 'detail'].join(',')];
  for (const e of ev) rows.push([new Date(e.time).toISOString(), formatDayClock(e.time, race.timezone), e.mile?.toFixed(2) ?? '', e.kind, esc(e.detail)].join(','));
  return rows.join('\n');
}

export function PostRace({ raceId }: { raceId: string }) {
  const race = useRace(raceId)!;
  const update = useStore((s) => s.update);
  const duplicateRace = useStore((s) => s.duplicateRace);
  const gpxRef = useRef<HTMLInputElement>(null);
  const [track, setTrack] = useState<{ times: number[]; miles: number[] } | undefined>();
  const [trackMsg, setTrackMsg] = useState<string>();
  const st = sortedStations(race);
  const plan = goalPlan(race);
  const done = completedSections(race);
  const u = race.units.system;

  const trackMile = useMemo(() => {
    if (!track) return undefined;
    return (t: number) => {
      const { times, miles } = track;
      if (t < times[0] || t > times[times.length - 1]) return undefined;
      let lo = 0, hi = times.length - 1;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (times[m] <= t) lo = m;
        else hi = m;
      }
      return miles[lo];
    };
  }, [track]);
  const timeline = useMemo(() => buildTimeline(race, trackMile), [race, trackMile]);
  const timedOnly = !track && (st[st.length - 1]?.mile ?? 0) < 0.1;

  const rows = race.sections.map((sec, i) => {
    const c = done.find((d) => d.index === i);
    const dep = logFor(race, st[i].id);
    const arrLog = logFor(race, st[i + 1].id);
    const stopMin = arrLog?.arrivedAt !== undefined && arrLog.departedAt !== undefined ? (arrLog.departedAt - arrLog.arrivedAt) / 60000 : undefined;
    let carbs = 0, fluid = 0, sodium = 0, skips = 0, logged = false;
    if (c) {
      for (const l of race.intake) {
        if (l.time < c.departedAt || l.time > c.arrivedAt) continue;
        logged = true;
        if (l.status === 'skipped') {
          skips++;
          continue;
        }
        const n = nutrientsOf(l, race.foods);
        carbs += n.carbsG;
        fluid += n.fluidMl;
        sodium += n.sodiumMg;
      }
    }
    const hours = c ? c.movingMin / 60 : 0;
    return { sec, i, c, pred: dep?.predicted, plannedMin: plan.sections[i]?.goalMovingMin, stopMin, carbs, fluid, sodium, skips, logged, hours };
  });

  const ratios = rows.filter((r) => r.c && r.pred && r.c.movingMin >= 10).map((r) => r.c!.movingMin / r.pred!.likelyMin);
  const avgRatio = ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : undefined;
  const maxRatio = ratios.length ? Math.max(...ratios) : undefined;

  const exportAll = () => download(`${race.name.replace(/\W+/g, '-')}-race.json`, JSON.stringify({ exportedAt: new Date().toISOString(), race, timeline }, null, 2));
  const exportCsv = () => download(`${race.name.replace(/\W+/g, '-')}-timeline.csv`, toCsv(race, timeline), 'text/csv');
  const analysisPrompt = () => {
    const sections = rows
      .map(
        (r) =>
          `${st[r.i].name} -> ${st[r.i + 1].name}: ${r.sec.miles} mi, +${r.sec.gainOverrideFt ?? r.sec.gainFt} ft; planned ${r.plannedMin ? formatDuration(r.plannedMin) : '-'}; predicted likely ${r.pred ? formatDuration(r.pred.likelyMin) : '-'} slow ${r.pred ? formatDuration(r.pred.slowMin) : '-'}; actual ${r.c ? formatDuration(r.c.movingMin) : '-'}; stop after ${r.stopMin !== undefined ? formatDuration(r.stopMin) : '-'}; logged carbs ${Math.round(r.carbs)} g, fluid ${Math.round(r.fluid)} ml, sodium ${Math.round(r.sodium)} mg, skipped doses ${r.skips}`,
      )
      .join('\n');
    return `I'm an ultrarunner reviewing a race I ran uncrewed. My targets were ${race.targets.carbsGPerH} g carbs/h, ${race.targets.fluidMlPerH} ml fluid/h and ${race.targets.sodiumMgPerH} mg sodium/h. Look at intake versus target over time, whether low points ("feeling_bad" events) follow fueling gaps, how predicted section times compared to actual, and suggest how I should tune my targets, night slowdown and slow-case multiplier for next time.\n\nSections:\n${sections}\n\nTimeline (CSV):\n${toCsv(race, timeline)}`;
  };

  const onTrack = async (file?: File) => {
    if (!file) return;
    try {
      const g = parseGpx(await file.text());
      const timed = g.points.filter((p) => p.time !== undefined);
      if (timed.length < 2) throw new Error('This GPX has no timestamps. Export the recorded activity (not the course) from Strava or Garmin Connect.');
      const prof = buildProfile(timed);
      setTrack({ times: timed.map((p) => p.time!), miles: prof.cumMiles });
      setTrackMsg(`Matched against ${timed.length.toLocaleString()} recorded points, ${prof.totalMiles.toFixed(1)} mi.`);
    } catch (e) {
      setTrackMsg(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <main className="page has-companion">
      <header className="top">
        <div className="grow">
          <h1 className="ellipsis">{race.name}</h1>
          <p className="sub">Review</p>
        </div>
      </header>

      <FuelingCard race={race} />
      {trackMsg && <p className="panel">{trackMsg}</p>}
      <input ref={gpxRef} type="file" accept=".gpx,application/gpx+xml,application/xml" hidden onChange={(e) => (onTrack(e.target.files?.[0]), (e.target.value = ''))} />
      <Companion
        label="Export"
        sheetTitle="Export"
        sheet={[
          { id: 'json', label: 'Everything (JSON)', detail: 'Plan, times, intake and notes.', primary: true, onClick: exportAll },
          { id: 'csv', label: 'Timeline (CSV)', detail: 'One row per event, for a spreadsheet.', onClick: exportCsv },
          {
            id: 'ai',
            label: 'Copy for AI analysis',
            detail: 'A ready-made prompt with your data.',
            onClick: async () => {
              const text = analysisPrompt();
              try {
                await navigator.clipboard.writeText(text);
                alert('Copied. Paste it into Claude or another assistant for analysis.');
              } catch {
                download(`${race.name.replace(/\W+/g, '-')}-analysis.txt`, text, 'text/plain');
              }
            },
          },
          { id: 'gpx', label: 'Match recorded GPX', detail: 'Place every entry by mile using your Strava or Garmin file.', onClick: () => gpxRef.current?.click() },
        ]}
        actions={[
          { id: 'run', label: 'Race mode', icon: Icons.play, onClick: () => go(`/race/${raceId}/run`) },
          { id: 'setup', label: 'Setup', icon: Icons.settings, onClick: () => go(`/race/${raceId}/setup/course`) },
          { id: 'dup', label: 'Duplicate', icon: Icons.copy, onClick: () => go(`/race/${duplicateRace(raceId)}/setup/course`) },
          { id: 'home', label: 'Home', icon: Icons.home, onClick: () => go('/') },
        ]}
      />

      <Section title="Sections">
        {!done.length ? (
          <Empty>No completed sections yet.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>To</th>
                  <th>Plan</th>
                  <th>Predicted</th>
                  <th>Actual</th>
                  <th>Pace</th>
                  <th>Stop</th>
                  <th>Carbs/h</th>
                  <th>Fluid/h</th>
                  <th>Skips</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  if (!r.c) return null;
                  const inRange = r.pred ? r.c.movingMin <= r.pred.slowMin && r.c.movingMin >= r.pred.fastMin : undefined;
                  const cph = r.hours ? r.carbs / r.hours : 0;
                  const fph = r.hours ? r.fluid / r.hours : 0;
                  return (
                    <tr key={r.i}>
                      <td>{st[r.i + 1].name}</td>
                      <td>{r.plannedMin ? formatDuration(r.plannedMin) : ''}</td>
                      <td>{r.pred ? `${formatDuration(r.pred.likelyMin)}–${formatDuration(r.pred.slowMin)}` : ''}</td>
                      <td>
                        {formatDuration(r.c.movingMin)}{' '}
                        {inRange !== undefined && <Badge tone={inRange ? 'ok' : 'warn'}>{inRange ? 'in range' : r.c.movingMin > r.pred!.slowMin ? 'slower' : 'faster'}</Badge>}
                      </td>
                      <td>{(r.c.movingMin / r.c.effortMiles).toFixed(1)}</td>
                      <td>{r.stopMin !== undefined ? formatDuration(r.stopMin) : ''}</td>
                      <td>{r.logged ? <Badge tone={cph >= race.targets.carbsGPerH * 0.85 ? 'ok' : 'warn'}>{Math.round(cph)}</Badge> : <span className="muted">n/a</span>}</td>
                      <td>{r.logged ? <Badge tone={fph >= race.targets.fluidMlPerH * 0.85 ? 'ok' : 'warn'}>{Math.round(fph)}</Badge> : <span className="muted">n/a</span>}</td>
                      <td>{r.skips || ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">Pace is minutes per effort-mile, moving time only. Targets: {race.targets.carbsGPerH} g carbs/h, {race.targets.fluidMlPerH} ml/h.</p>
        {avgRatio !== undefined && (
          <div className="tune">
            <h3>Tune for next time</h3>
            <p>
              Sections took {Math.round(avgRatio * 100)}% of the predicted likely time on average, and {Math.round(maxRatio! * 100)}% at worst. Your slow case is
              set to {Math.round(race.prediction.slowMultiplier * 100)}%.
            </p>
            {maxRatio! > race.prediction.slowMultiplier && (
              <button className="btn btn-sm" onClick={() => update(raceId, (r) => ({ ...r, prediction: { ...r.prediction, slowMultiplier: Math.ceil(maxRatio! * 20) / 20 } }))}>
                Set slow case to {Math.round((Math.ceil(maxRatio! * 20) / 20) * 100)}%
              </button>
            )}
          </div>
        )}
      </Section>

      <Section title={`Timeline (${timeline.length})`}>
        {!timeline.length ? (
          <Empty>Nothing logged yet.</Empty>
        ) : (
          <ul className="timeline">
            {timeline.map((e, i) => (
              <li key={i} className={`tl tl-${e.kind}`}>
                <span className="tl-time">{formatDayClock(e.time, race.timezone)}</span>
                <span className="tl-mile">{e.mile !== undefined && timedOnly === false ? `mi ${(u === 'metric' ? e.mile * 1.609344 : e.mile).toFixed(1)}` : ''}</span>
                <span className="tl-detail">
                  <b>{e.kind.replace('_', ' ')}</b> {e.detail}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {race.notes.some((n) => n.audioDataUrl) && (
        <Section title="Voice notes to fix">
          <ul className="notes">
            {race.notes
              .filter((n) => n.audioDataUrl)
              .map((n) => (
                <li key={n.id}>
                  <div className="muted small">
                    {formatDayClock(n.time, race.timezone)}
                    {n.text ? `: heard "${n.text}"` : ''}
                    {n.pending ? ` · waiting to be turned into text${n.error && n.error !== 'offline' ? ` (${n.error})` : ''}` : ''}
                  </div>
                  <audio controls src={n.audioDataUrl} />
                  {n.pending && (
                    <button
                      className="btn btn-sm"
                      onClick={async () => {
                        try {
                          const r = await resolveNote(useStore.getState().races[raceId], n.id);
                          setTrackMsg(r.parsed.items.length || r.parsed.waterMl ? `Logged: ${r.transcript}` : `Heard "${r.transcript}", no food matched.`);
                        } catch (e) {
                          setTrackMsg(transcribeMessage(e instanceof TranscribeError ? e.code : 'network'));
                        }
                      }}
                    >
                      Try now
                    </button>
                  )}
                </li>
              ))}
          </ul>
        </Section>
      )}
    </main>
  );
}

function FuelingCard({ race }: { race: Race }) {
  const f = fuelingSummary(race);
  if (!f) return null;
  const u = race.units.system;
  const pct = (a: number, t: number) => (t > 0 ? Math.round((a / t) * 100) : 0);
  const tone = (p: number) => (p >= 90 ? 'ok' : p >= 70 ? 'warn' : 'bad');
  const rows = [
    { label: 'Carbs', got: `${Math.round(f.perHour.carbsG)} g/h`, want: `${f.target.carbsG} g/h`, p: pct(f.perHour.carbsG, f.target.carbsG) },
    { label: 'Fluid', got: `${fmtFluid(f.perHour.fluidMl, u)}/h`, want: `${fmtFluid(f.target.fluidMl, u)}/h`, p: pct(f.perHour.fluidMl, f.target.fluidMl) },
    { label: 'Sodium', got: `${Math.round(f.perHour.sodiumMg)} mg/h`, want: `${f.target.sodiumMg} mg/h`, p: pct(f.perHour.sodiumMg, f.target.sodiumMg) },
  ];
  const skipped = f.alarms.reduce((a, x) => a + x.skipped, 0);
  const done = f.alarms.reduce((a, x) => a + x.done, 0);
  return (
    <Section title="Fueling">
      <p className="muted small">
        {formatDuration(f.movingHours * 60)} moving{f.stopMin >= 1 ? `, ${formatDuration(f.stopMin)} stopped` : ''}. Logged intake per moving hour against your targets.
      </p>
      {f.logged && f.movingHours < 1 / 6 ? (
        <p>Too short to compare per hour. Logged: {Math.round(f.total.carbsG)} g carbs, {fmtFluid(f.total.fluidMl, u)} fluid, {Math.round(f.total.sodiumMg)} mg sodium.</p>
      ) : !f.logged ? (
        <Empty>Nothing logged. Answer alarms with Done or Skip, or use Quick log, and this fills in.</Empty>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th></th>
                  <th>Logged</th>
                  <th>Target</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.label}>
                    <td>
                      <b>{r.label}</b>
                    </td>
                    <td>{r.got}</td>
                    <td>{r.want}</td>
                    <td>
                      <Badge tone={tone(r.p)}>{r.p}%</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(() => {
            const also = [
              `${Math.round(f.perHour.calories)} kcal`,
              ...(f.total.fatG >= 1 ? [`${Math.round(f.perHour.fatG)} g fat`] : []),
              ...(f.total.proteinG >= 1 ? [`${Math.round(f.perHour.proteinG)} g protein`] : []),
              ...NUTRIENTS.filter((n) => n.group === 'electrolytes' && n.key !== 'sodiumMg' && f.total[n.key] >= 1).map((n) => `${Math.round(f.perHour[n.key])} ${n.unit} ${n.label.toLowerCase()}`),
            ];
            return <p className="small">Also per hour: {also.join(', ')}.</p>;
          })()}
          <p>
            Alarms: {done} done, {skipped} skipped
            {skipped ? ` (${f.alarms.filter((a) => a.skipped).map((a) => `${a.skipped} ${a.kind}`).join(', ')})` : ''}.
            {f.feelingBad ? ` Feeling bad marked ${f.feelingBad} time${f.feelingBad > 1 ? 's' : ''}.` : ''}
          </p>
          <p className="muted small">Only what you logged counts. Food eaten without a tap is not in here.</p>
        </>
      )}
    </Section>
  );
}
