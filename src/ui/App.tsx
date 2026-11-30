import { useEffect, useMemo, useState } from 'react';
import { flushPending } from '../state/transcribe';
import { refreshForecasts } from '../state/forecast';
import { getPhase, isStale } from '../engine/race';
import type { Race } from '../engine/types';
import { alarmTitle, respond, useAlarmRunner } from '../state/alarms';
import { stopSpeaking } from '../state/device';
import { useStore } from '../state/store';
import { go, useHashRoute } from './router';
import { CardScreen } from './screens/RaceMode';
import { PostRace } from './screens/PostRace';
import { RaceMode } from './screens/RaceMode';
import { Races } from './screens/Races';
import { Setup } from './screens/Setup';
import { LongRunNew } from './screens/LongRunNew';
import { Wizard } from './screens/Wizard';

export function App() {
  const route = useHashRoute();
  const hydrated = useStore((s) => s.hydrated);
  const races = useStore((s) => s.races);

  // The race in progress (if any) runs alarms on every screen.
  // Recheck every minute so a race left running goes quiet once it's been idle for hours.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  const active = useMemo(() => {
    // A forgotten race (no taps for hours) stays quiet until the runner resumes it.
    const now = Date.now();
    const live = Object.values(races).filter((r) => {
      const k = getPhase(r).kind;
      return (k === 'moving' || k === 'at_station' || k === 'sleeping') && !isStale(r, now);
    });
    return live.sort((a, b) => lastTouch(b) - lastTouch(a))[0];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [races, tick]);

  // Voice notes recorded without signal get logged once the phone is back online.
  useEffect(() => {
    if (!hydrated) return;
    void flushPending();
    void refreshForecasts();
    const on = () => (void flushPending(), void refreshForecasts());
    window.addEventListener('online', on);
    const t = setInterval(on, 5 * 60_000);
    return () => {
      window.removeEventListener('online', on);
      clearInterval(t);
    };
  }, [hydrated]);

  if (!hydrated) return <div className="loading">Loading…</div>;

  let screen;
  const [a, id, b, c] = route;
  if (a === 'race' && id && races[id]) {
    if (b === 'run') screen = <RaceMode raceId={id} />;
    else if (b === 'card') screen = <CardScreen raceId={id} />;
    else if (b === 'post') screen = <PostRace raceId={id} />;
    else if (b === 'wizard') screen = <Wizard raceId={id} step={Number(c) || 1} />;
    else screen = <Setup raceId={id} tab={c ?? 'course'} />;
  } else if (a === 'longrun') {
    screen = <LongRunNew />;
  } else {
    screen = <Races />;
  }

  return (
    <>
      {active && <AlarmLayer race={active} onRaceScreen={a === 'race' && id === active.id && (b === 'run' || b === 'card')} />}
      {screen}
    </>
  );
}

function lastTouch(r: Race): number {
  return Math.max(0, ...r.stationLogs.flatMap((l) => [l.arrivedAt ?? 0, l.departedAt ?? 0]));
}

function AlarmLayer({ race, onRaceScreen }: { race: Race; onRaceScreen: boolean }) {
  const { due, wakeDue } = useAlarmRunner(race);
  const wake = useStore((s) => s.wake);
  const update = useStore((s) => s.update);

  if (wakeDue) {
    return (
      <div className="overlay alarm-overlay wake" role="alertdialog" aria-label="Wake up alarm">
        <div className="alarm-kind">Wake up</div>
        <div className="alarm-dose">Sleep alarm</div>
        <div className="alarm-actions">
          <button
            className="btn btn-xl btn-primary"
            onClick={() => {
              stopSpeaking();
              wake(race.id);
              go(`/race/${race.id}/card`);
            }}
          >
            I&rsquo;m up
          </button>
          <button
            className="btn btn-lg"
            onClick={() => {
              stopSpeaking();
              update(race.id, (r) => ({ ...r, wakeAt: Date.now() + 10 * 60_000 }));
            }}
          >
            10 more min
          </button>
        </div>
      </div>
    );
  }

  const a = due[0];
  if (!a) {
    return !onRaceScreen ? (
      <button className="live-pill" onClick={() => go(`/race/${race.id}/run`)}>
        Race in progress: open race mode
      </button>
    ) : null;
  }
  return (
    <div className={`overlay alarm-overlay kind-${a.kinds.length > 1 ? 'all' : a.kinds[0]}`} role="alertdialog" aria-label={`${alarmTitle(a)} alarm`}>
      <div className="alarm-kind">{alarmTitle(a)}</div>
      {a.doses.map((d) => (
        <div className="alarm-dose" key={d.kind}>
          {d.text}
        </div>
      ))}
      {due.length > 1 && <div className="alarm-more">+{due.length - 1} more alarm{due.length > 2 ? 's' : ''} waiting</div>}
      <div className="alarm-actions">
        <button className="btn btn-xl btn-primary" onClick={() => (stopSpeaking(), respond(race.id, a, 'done'))}>
          Done
        </button>
        <div className="row">
          <button className="btn btn-lg" onClick={() => (stopSpeaking(), respond(race.id, a, 'skipped'))}>
            Skip
          </button>
          <button className="btn btn-lg" onClick={() => (stopSpeaking(), respond(race.id, a, 'snooze'))}>
            Snooze {race.alarms.snoozeMin} min
          </button>
        </div>
      </div>
    </div>
  );
}
