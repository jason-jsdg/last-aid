import { isStale, lastActivity } from '../engine/race';
import { formatDayClock } from '../engine/time';
import type { Race } from '../engine/types';
import { useStore } from '../state/store';
import { go } from './router';

/** Asks what to do with a race that was left running (no taps for hours). */
export function StalePrompt({ race, openOnResume }: { race: Race; openOnResume?: boolean }) {
  const resumeRace = useStore((s) => s.resumeRace);
  const finishNow = useStore((s) => s.finishNow);
  if (!isStale(race)) return null;
  const isRun = race.kind === 'long_run';
  return (
    <section className="panel stale" role="alert">
      <h2>{isRun ? 'Still on this run?' : 'Still in this race?'}</h2>
      <p>
        <b>{race.name}</b> is still marked in progress. Nothing was tapped since {formatDayClock(lastActivity(race), race.timezone)}, so its alarms are paused.
      </p>
      <div className="row gap wrap">
        <button
          className="btn btn-primary"
          onClick={() => {
            if (confirm(`End ${race.name} now? You can still review it.`)) finishNow(race.id);
          }}
        >
          {isRun ? 'End it' : 'End the race'}
        </button>
        <button
          className="btn"
          onClick={() => {
            resumeRace(race.id);
            if (openOnResume) go(`/race/${race.id}/run`);
          }}
        >
          Keep going
        </button>
      </div>
    </section>
  );
}
