import { useEffect, useMemo, useRef, useState } from 'react';
import { haversineMiles } from '../../engine/course';
import { buildCard, estimateCarrying, getPhase, intakeBalance, logFor, sortedStations } from '../../engine/race';
import { formatClock, formatDuration } from '../../engine/time';
import type { Race } from '../../engine/types';
import { fmtDist } from '../../engine/units';
import { alarmTitle, computeAlarms } from '../../state/alarms';
import { setWakeLock, speak, vibrate } from '../../state/device';
import { useRace, useStore } from '../../state/store';
import { CardView } from '../CardView';
import { Companion, Icons, type CompanionAction } from '../Companion';
import { DateTimeInput } from '../kit';
import { go } from '../router';
import { QuickLog } from './QuickLog';

export function CardScreen({ raceId }: { raceId: string }) {
  return <RaceMode raceId={raceId} />;
}

export function RaceMode({ raceId }: { raceId: string }) {
  const race = useRace(raceId)!;
  const ph = getPhase(race);
  const st = sortedStations(race);
  const [now, setNow] = useState(Date.now());
  const [screenOn, setScreenOn] = useState(false);
  const [showFix, setShowFix] = useState(false);
  const undoLast = useStore((s) => s.undoLast);
  const [toast, setToast] = useState<string>();
  const passThrough = useStore((s) => s.passThrough);
  const finishNow = useStore((s) => s.finishNow);
  const isRun = race.kind === 'long_run';
  const canLog = ph.kind === 'moving' || ph.kind === 'at_station';
  const nextStation = ph.kind === 'moving' ? st[ph.fromIndex + 1] : undefined;

  // The companion's compass. End is destructive, so it always sits in the same slot.
  const actions: CompanionAction[] = [
    {
      id: 'undo',
      label: 'Undo',
      icon: Icons.undo,
      onClick: () => {
        const label = undoLast(raceId);
        setToast(label ? `Undid: ${label}` : 'Nothing to undo');
      },
    },
    ...(ph.kind !== 'not_started' ? [{ id: 'fix', label: 'Fix times', icon: Icons.clock, onClick: () => setShowFix(true) }] : []),
    {
      id: 'screen',
      label: screenOn ? 'Screen on' : 'Screen',
      icon: Icons.sun,
      active: screenOn,
      onClick: () => {
        setScreenOn(!screenOn);
        setToast(screenOn ? 'Screen can turn off again.' : 'Screen stays on. Uses more battery.');
      },
    },
    ...(nextStation && ph.kind === 'moving' && ph.fromIndex + 1 < st.length - 1
      ? [
          {
            id: 'pass',
            label: isRun ? 'Skip refill' : 'Pass thru',
            icon: Icons.skip,
            onClick: () => confirm(`${isRun ? 'Skip' : 'Pass through'} ${nextStation.name} without stopping?`) && passThrough(raceId),
          },
        ]
      : []),
    ...(ph.kind === 'finished'
      ? [{ id: 'review', label: 'Review', icon: Icons.chart, onClick: () => go(`/race/${raceId}/post`) }]
      : []),
    { id: 'setup', label: 'Setup', icon: Icons.settings, onClick: () => go(`/race/${raceId}/setup/course`) },
    ...(isRun && (ph.kind === 'moving' || ph.kind === 'at_station')
      ? [
          {
            id: 'end',
            label: 'End run',
            icon: Icons.flag,
            destructive: true,
            onClick: () => confirm('End the run now?') && (finishNow(raceId), speak('Run done. Nice work.')),
          },
        ]
      : []),
  ];

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    void setWakeLock(screenOn);
    const re = () => document.visibilityState === 'visible' && screenOn && setWakeLock(true);
    document.addEventListener('visibilitychange', re);
    return () => document.removeEventListener('visibilitychange', re);
  }, [screenOn]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(undefined), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  useGeofence(race);

  if (st.length < 2) {
    return (
      <main className="page">
        <p className="empty">This race needs a start and a finish before race mode works.</p>
        <button className="btn" onClick={() => go(`/race/${raceId}/setup/stations`)}>
          Set up aid stations
        </button>
      </main>
    );
  }

  return (
    <main className="page race">
      <header className="top compact">
        <button className="btn btn-ghost" onClick={() => go('/')}>
          ‹
        </button>
        <div className="grow ellipsis">
          <div className="race-title">{race.name}</div>
          <div className="muted small">
            {formatClock(now, race.timezone)}
            {ph.kind !== 'not_started' && logFor(race, st[0].id)?.departedAt !== undefined && <> · {formatDuration((now - logFor(race, st[0].id)!.departedAt!) / 60000)} elapsed</>}
          </div>
        </div>
      </header>

      {ph.kind === 'not_started' && <PreStart race={race} now={now} />}
      {ph.kind === 'moving' && <Moving race={race} now={now} fromIndex={ph.fromIndex} departedAt={ph.departedAt} />}
      {ph.kind === 'at_station' && <AtStation race={race} now={now} index={ph.index} arrivedAt={ph.arrivedAt} />}
      {ph.kind === 'sleeping' && <Sleeping race={race} index={ph.index} sleepStart={ph.sleepStart} />}
      {ph.kind === 'finished' && (
        <section className="panel center">
          <h2 className="huge">{race.kind === 'long_run' ? 'Run done' : 'Finished'}</h2>
          <p>
            {formatClock(ph.finishedAt, race.timezone)}, {formatDuration((ph.finishedAt - (logFor(race, st[0].id)?.departedAt ?? race.start)) / 60000)} total.
          </p>
          <button className="btn btn-primary btn-lg" onClick={() => go(`/race/${raceId}/post`)}>
            {race.kind === 'long_run' ? 'How did fueling go?' : 'Review and export'}
          </button>
        </section>
      )}

      {showFix && (
        <section className="panel">
          <div className="panel-head">
            <h2>Fix times</h2>
            <button className="btn btn-sm" onClick={() => setShowFix(false)}>
              Done
            </button>
          </div>
          <FixTimes race={race} />
        </section>
      )}

      <Companion
        label={canLog ? 'Quick log' : 'Actions'}
        sheetTitle="Quick log"
        sheet={canLog ? <QuickLog race={race} onToast={setToast} bare /> : undefined}
        actions={actions}
      />
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </main>
  );
}

function PreStart({ race, now }: { race: Race; now: number }) {
  const startRace = useStore((s) => s.startRace);
  const update = useStore((s) => s.update);
  const isRun = race.kind === 'long_run';
  const departAt = isRun ? now : Math.max(now, race.start);
  const card = useMemo(() => buildCard(race, 0, departAt), [race, departAt]);
  const checks = race.cardChecks?.stationId === sortedStations(race)[0].id ? race.cardChecks.keys : [];
  const toggle = (k: string) =>
    update(race.id, (r) => {
      const cur = r.cardChecks?.stationId === sortedStations(r)[0].id ? r.cardChecks.keys : [];
      return { ...r, cardChecks: { stationId: sortedStations(r)[0].id, keys: cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k] } };
    });
  return (
    <>
      <section className="panel center">
        <p className="muted">
          {isRun
            ? 'Pack from the card, then tap Start when you head out.'
            : `Start ${formatClock(race.start, race.timezone)}. Pack from the card, then tap Start when the gun goes.`}
        </p>
        <button
          className="btn btn-xl btn-primary"
          onClick={() => {
            const early = (race.start - Date.now()) / 60000;
            if (!isRun && early > 30 && !confirm(`The race is scheduled for ${formatClock(race.start, race.timezone)}, ${formatDuration(early)} from now. Start now anyway? To practice without touching race-day data, go back and Duplicate the race first.`)) return;
            startRace(race.id);
            const r = useStore.getState().races[race.id];
            const next = sortedStations(r)[1];
            speak(`${isRun ? 'Run' : 'Race'} started. ${isRun && r.stations.length === 2 ? '' : `First stop ${next.name}. `}Alarms are on.`);
          }}
        >
          {isRun ? 'Start run' : 'Start race'}
        </button>
      </section>
      {card && <CardView race={race} card={card} checked={checks} onToggle={toggle} />}
    </>
  );
}

function Moving({ race, now, fromIndex, departedAt }: { race: Race; now: number; fromIndex: number; departedAt: number }) {
  const arrive = useStore((s) => s.arrive);
  const st = sortedStations(race);
  const from = st[fromIndex];
  const next = st[fromIndex + 1];
  const pred = logFor(race, from.id)?.predicted;
  const { upcoming } = computeAlarms(race, now);
  const section = race.sections[fromIndex];
  const elapsedMin = (now - departedAt) / 60000;
  const bal = intakeBalance(race, now);

  const onArrive = () => {
    arrive(race.id);
    vibrate([200]);
    const r = useStore.getState().races[race.id];
    const ph = getPhase(r);
    if (ph.kind === 'at_station') {
      const card = buildCard(r, ph.index, Date.now(), ph.arrivedAt);
      if (card) speak(card.speech);
    } else if (ph.kind === 'finished') {
      speak('You finished. Well done.');
    }
  };

  return (
    <>
      <section className="panel moving">
        <div className="muted">Heading to</div>
        <h2 className="huge">{next.name}</h2>
        <div className="big-line">
          {section.miles > 0 ? (
            <>
              mile {next.mile.toFixed(1)} · {fmtDist(section.miles, race.units.system)}
            </>
          ) : (
            <>planned {formatDuration(section.goalMinutesOverride ?? 0)}</>
          )}
        </div>
        <div className="stats">
          <div>
            <b>{formatDuration(elapsedMin)}</b>
            <span>since {from.name.replace(/^Start: /, '')}</span>
          </div>
          {pred && (
            <div>
              <b>
                {formatClock(departedAt + pred.likelyMin * 60000, race.timezone)}–{formatClock(departedAt + pred.slowMin * 60000, race.timezone)}
              </b>
              <span>expected arrival</span>
            </div>
          )}
          {upcoming[0] && (
            <div>
              <b>{formatDuration(Math.max(0, (upcoming[0].dueAt - now) / 60000))}</b>
              <span>next alarm: {alarmTitle(upcoming[0]).toLowerCase()}</span>
            </div>
          )}
        </div>
        {pred && elapsedMin > pred.slowMin && (
          <p className="warn-text">Past the slow case for this section. Ration fluid and keep eating.</p>
        )}
        <button className="btn btn-xl btn-primary" onClick={onArrive}>
          I&rsquo;m here
        </button>
        {bal.tracked && bal.movingHours > 0.5 && (
          <p className="muted small">
            Logged so far: {Math.round(bal.consumed.carbsG)} of {Math.round(bal.target.carbsG)} g carbs for completed sections.
          </p>
        )}
      </section>
    </>
  );
}

function AtStation({ race, now, index, arrivedAt }: { race: Race; now: number; index: number; arrivedAt: number }) {
  const leave = useStore((s) => s.leave);
  const sleep = useStore((s) => s.sleep);
  const update = useStore((s) => s.update);
  const st = sortedStations(race);
  const here = st[index];
  const card = useMemo(() => buildCard(race, index, Math.max(now, arrivedAt), arrivedAt), [race, index, now, arrivedAt]);
  const checks = race.cardChecks?.stationId === here.id ? race.cardChecks.keys : [];
  const [sleepPick, setSleepPick] = useState(false);
  const toggle = (k: string) =>
    update(race.id, (r) => {
      const cur = r.cardChecks?.stationId === here.id ? r.cardChecks.keys : [];
      return { ...r, cardChecks: { stationId: here.id, keys: cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k] } };
    });

  return (
    <>
      <section className="panel at">
        <div className="muted">
          At {here.name} · {formatDuration((now - arrivedAt) / 60000)} here
        </div>
      </section>
      {card && <CardView race={race} card={card} checked={checks} onToggle={toggle} />}
      <PackEditor race={race} index={index} />
      <section className="panel center sticky-actions">
        <button
          className="btn btn-xl btn-primary"
          onClick={() => {
            leave(race.id);
            const first = race.alarms.alarms.filter((a) => a.enabled).map((a) => (race.alarms.shared ? race.alarms.sharedIntervalMin : a.intervalMin));
            speak(`Leaving ${here.name}. ${first.length ? `First alarm in ${Math.min(...first)} minutes.` : ''}`);
          }}
        >
          Leaving
        </button>
        {!sleepPick ? (
          <button className="btn btn-lg" onClick={() => setSleepPick(true)}>
            Sleeping
          </button>
        ) : (
          <div>
            <div className="muted">Wake me in</div>
            <div className="row gap wrap center-row">
              {[20, 30, 45, 60, 90, 120].map((m) => (
                <button key={m} className="btn btn-lg" onClick={() => (sleep(race.id, m), speak(`Sleep well. Alarm in ${m} minutes.`))}>
                  {m} min
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    </>
  );
}

function PackEditor({ race, index }: { race: Race; index: number }) {
  const update = useStore((s) => s.update);
  const here = sortedStations(race)[index];
  const carrying = estimateCarrying(race, index);
  const [open, setOpen] = useState(false);
  const total = Object.values(carrying.items).reduce((a, b) => a + b, 0);
  const set = (id: string, n: number) =>
    update(race.id, (r) => {
      const cur = estimateCarrying(r, index);
      return { ...r, packOverride: { stationId: here.id, items: { ...cur.items, [id]: Math.max(0, n) }, waterMl: cur.waterMl } };
    });
  return (
    <section className="panel">
      <button className="btn btn-ghost full" onClick={() => setOpen(!open)} aria-expanded={open}>
        Still in my pack: {total ? `${total} item${total > 1 ? 's' : ''}` : 'nothing counted'} {open ? '▴' : '▾'}
      </button>
      {open && (
        <ul className="pack">
          {race.foods.map((f) => (
            <li key={f.id} className="row between">
              <span>{f.name}</span>
              <span className="row gap">
                <button className="btn btn-sm" aria-label={`One less ${f.name}`} onClick={() => set(f.id, (carrying.items[f.id] ?? 0) - 1)}>
                  −
                </button>
                <b className="count">{carrying.items[f.id] ?? 0}</b>
                <button className="btn btn-sm" aria-label={`One more ${f.name}`} onClick={() => set(f.id, (carrying.items[f.id] ?? 0) + 1)}>
                  +
                </button>
              </span>
            </li>
          ))}
          <li className="muted small">Skipped alarm doses are counted automatically. Adjust if you have more left. The card updates.</li>
        </ul>
      )}
    </section>
  );
}

function Sleeping({ race, index, sleepStart }: { race: Race; index: number; sleepStart: number }) {
  const wake = useStore((s) => s.wake);
  const update = useStore((s) => s.update);
  const here = sortedStations(race)[index];
  return (
    <section className="panel center sleeping">
      <h2 className="huge">Sleeping</h2>
      <p>
        At {here.name} since {formatClock(sleepStart, race.timezone)}.
      </p>
      {race.wakeAt ? <p className="big-line">Alarm at {formatClock(race.wakeAt, race.timezone)}</p> : <p>No wake-up alarm set.</p>}
      <div className="row gap wrap center-row">
        {[10, 20, 30].map((m) => (
          <button key={m} className="btn" onClick={() => update(race.id, (r) => ({ ...r, wakeAt: (r.wakeAt ?? Date.now()) + m * 60_000 }))}>
            +{m} min
          </button>
        ))}
      </div>
      <button className="btn btn-xl btn-primary" onClick={() => wake(race.id)}>
        I&rsquo;m awake
      </button>
      <p className="muted small">Intake alarms are paused. Keep Last Aid open so the wake-up alarm can fire.</p>
    </section>
  );
}

function FixTimes({ race }: { race: Race }) {
  const act = useStore((s) => s.act);
  const st = sortedStations(race);
  const set = (stationId: string, field: 'arrivedAt' | 'departedAt', v: number | undefined) =>
    act(race.id, 'Edit time', (r) => ({
      ...r,
      stationLogs: r.stationLogs.some((l) => l.stationId === stationId)
        ? r.stationLogs.map((l) => (l.stationId === stationId ? { ...l, [field]: v, source: 'edit' as const } : l))
        : [...r.stationLogs, { stationId, [field]: v, source: 'edit' as const }],
    }));
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Station</th>
            <th>Arrived</th>
            <th>Left</th>
          </tr>
        </thead>
        <tbody>
          {st.map((s, i) => {
            const l = logFor(race, s.id);
            const reached = l || (i > 0 && logFor(race, st[i - 1].id)?.departedAt !== undefined);
            if (!reached) return null;
            return (
              <tr key={s.id}>
                <td>{s.name}</td>
                <td>{i > 0 && <DateTimeInput ariaLabel={`Arrival at ${s.name}`} value={l?.arrivedAt} tz={race.timezone} onChange={(v) => set(s.id, 'arrivedAt', v)} />}</td>
                <td>{i < st.length - 1 && <DateTimeInput ariaLabel={`Departure from ${s.name}`} value={l?.departedAt} tz={race.timezone} onChange={(v) => set(s.id, 'departedAt', v)} />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="muted small">Tapped late? Fix the time here. Pace and predictions use these times.</p>
    </div>
  );
}

/** Optional GPS auto-arrival while moving. */
function useGeofence(race: Race) {
  const arrive = useStore((s) => s.arrive);
  const ph = getPhase(race);
  const target = ph.kind === 'moving' ? sortedStations(race)[ph.fromIndex + 1] : undefined;
  const enabled = !!race.geofence?.enabled && !!target && target.lat !== undefined && target.lon !== undefined;
  const radiusMi = (race.geofence?.radiusM ?? 150) / 1609.344;
  const fired = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!enabled || !navigator.geolocation || !target) return;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const d = haversineMiles({ lat: p.coords.latitude, lon: p.coords.longitude }, { lat: target.lat!, lon: target.lon! });
        if (d <= radiusMi && fired.current !== target.id) {
          fired.current = target.id;
          arrive(race.id, Date.now(), 'geofence');
          vibrate([300, 100, 300]);
          const r = useStore.getState().races[race.id];
          const p2 = getPhase(r);
          const card = p2.kind === 'at_station' ? buildCard(r, p2.index, Date.now(), p2.arrivedAt) : undefined;
          speak(`Arrived at ${target.name}. ${card?.speech ?? ''}`);
        }
      },
      () => undefined,
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 60_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [enabled, target, radiusMi, race.id, arrive]);
}
