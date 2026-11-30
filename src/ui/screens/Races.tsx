import { getPhase, sortedStations } from '../../engine/race';
import { demoRace } from '../../engine/setup';
import { formatDayClock, formatDuration } from '../../engine/time';
import { fmtDist } from '../../engine/units';
import { useStore } from '../../state/store';
import { Badge, Empty } from '../kit';
import { go } from '../router';

export function Races() {
  const races = useStore((s) => s.races);
  const createRace = useStore((s) => s.createRace);
  const deleteRace = useStore((s) => s.deleteRace);
  const duplicateRace = useStore((s) => s.duplicateRace);
  const list = Object.values(races).sort((a, b) => a.start - b.start);

  return (
    <main className="page">
      <header className="top">
        <div className="brand">
          <img src="./icon.svg" alt="" width={36} height={36} />
          <div>
            <h1>Last Aid</h1>
            <p className="sub">Your pocket crew chief. Works with no signal.</p>
          </div>
        </div>
      </header>

      <div className="row wrap gap">
        <button className="btn btn-primary" onClick={() => go(`/race/${createRace()}/setup/course`)}>
          + New race
        </button>
        <button className="btn btn-primary" onClick={() => go('/longrun')}>
          + Long run
        </button>
        <button className="btn" onClick={() => go(`/race/${createRace(demoRace())}/setup/course`)}>
          Load demo race
        </button>
      </div>

      {list.length === 0 && (
        <Empty>
          No races yet. Start a long run to practice your fueling, set up a race from its GPX, or load the demo race to see how the Aid Station Card works.
        </Empty>
      )}

      <ul className="race-list">
        {list.map((r) => {
          const ph = getPhase(r);
          const st = sortedStations(r);
          const total = st.length ? st[st.length - 1].mile : 0;
          const status =
            r.kind === 'long_run' && ph.kind === 'finished' ? (
              <Badge tone="ok">Done</Badge>
            ) : ph.kind === 'not_started' ? (
              <Badge>Planned</Badge>
            ) : ph.kind === 'finished' ? (
              <Badge tone="ok">Finished</Badge>
            ) : (
              <Badge tone="warn">In progress</Badge>
            );
          return (
            <li key={r.id} className="race-item">
              <button className="race-main" onClick={() => go(ph.kind === 'not_started' ? `/race/${r.id}/setup/course` : ph.kind === 'finished' ? `/race/${r.id}/post` : `/race/${r.id}/run`)}>
                <div className="race-name">{r.name}</div>
                <div className="race-meta">
                  {r.kind === 'long_run' ? (
                    <>Long run · {formatDayClock(r.start, r.timezone)} · {formatDuration(r.sections.reduce((a, s) => a + (s.goalMinutesOverride ?? 0), 0))}{total >= 1 ? ` · ${fmtDist(total, r.units.system)}` : ''} {status}</>
                  ) : (
                    <>{formatDayClock(r.start, r.timezone)} · {fmtDist(total, r.units.system)} · {st.length} stations {status}</>
                  )}
                </div>
              </button>
              <div className="row gap small">
                <button className="btn btn-sm" onClick={() => go(`/race/${r.id}/setup/course`)}>Setup</button>
                <button className="btn btn-sm" onClick={() => go(`/race/${r.id}/run`)}>Race mode</button>
                <button className="btn btn-sm" onClick={() => go(`/race/${r.id}/post`)}>Review</button>
                <button className="btn btn-sm" onClick={() => duplicateRace(r.id)}>Duplicate</button>
                <button
                  className="btn btn-sm btn-danger"
                  onClick={() => {
                    if (confirm(`Delete ${r.name}? This removes its plan and any race log.`)) deleteRace(r.id);
                  }}
                >
                  Delete
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <footer className="foot">
        Targets and thresholds are yours to set. Last Aid does the math. It is not nutrition or medical advice.
        <div className="version">Version {__APP_VERSION__}</div>
      </footer>
    </main>
  );
}
