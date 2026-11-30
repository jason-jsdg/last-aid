import { getPhase, isStale, sortedStations } from '../../engine/race';
import { StalePrompt } from '../StalePrompt';
import { demoRace, raceFromTemplate } from '../../engine/setup';
import { latestTemplate } from '../../engine/longrun';
import { formatDayClock, formatDuration } from '../../engine/time';
import { fmtDist } from '../../engine/units';
import { useRef, useState } from 'react';
import { migrateRace, uid } from '../../engine/defaults';
import type { Race } from '../../engine/types';
import { useStore } from '../../state/store';
import { Companion, Icons } from '../Companion';
import { Badge, Empty } from '../kit';
import { go } from '../router';

export function Races() {
  const races = useStore((s) => s.races);
  const createRace = useStore((s) => s.createRace);
  const fileRef = useRef<HTMLInputElement>(null);
  const [about, setAbout] = useState(false);
  const list = Object.values(races).sort((a, b) => a.start - b.start);

  return (
    <main className="page has-companion">
      <header className="top">
        <div className="brand">
          <img src="./icon.svg" alt="" width={36} height={36} />
          <div>
            <h1>Last Aid</h1>
            <p className="sub">Your pocket crew chief. Works with no signal.</p>
          </div>
        </div>
      </header>

      {list.filter((r) => isStale(r)).map((r) => (
        <StalePrompt key={r.id} race={r} openOnResume />
      ))}

      {list.length === 0 && (
        <Empty>
          Nothing here yet. Tap the round button to start a long run or add a race. Hold it for the demo race and more.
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
            </li>
          );
        })}
      </ul>

      <footer className="foot">
        Targets and thresholds are yours to set. Last Aid does the math. It is not nutrition or medical advice.
        <div className="version">Version {__APP_VERSION__}</div>
      </footer>
      {about && (
        <section className="panel">
          <div className="panel-head">
            <h2>About</h2>
            <button className="btn btn-sm" onClick={() => setAbout(false)}>
              Close
            </button>
          </div>
          <p>Last Aid tells you what to carry and what to expect at every aid station, and reminds you to eat and drink. Everything stays on this phone and works with no signal.</p>
          <p className="muted small">Version {__APP_VERSION__}</p>
        </section>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const data = JSON.parse(await f.text()) as Race;
            if (!data || !Array.isArray(data.stations)) throw new Error('Not a Last Aid plan.');
            const r = migrateRace({ ...data, id: uid('race'), createdAt: Date.now(), stationLogs: [], intake: [], notes: [] });
            go(`/race/${createRace(r)}/setup/course`);
          } catch (err) {
            alert(err instanceof Error ? err.message : String(err));
          }
        }}
      />
      <Companion
        label="New"
        sheetTitle="Start something"
        sheet={[
          { id: 'run', label: 'Long run', detail: 'Practice your race-day fueling. Pick a duration and go.', primary: true, onClick: () => go('/longrun') },
          { id: 'race', label: 'New race', detail: 'Four quick steps: course, pace, fuel, done.', onClick: () => go(`/race/${createRace(raceFromTemplate(latestTemplate(Object.values(races))))}/wizard/1`) },
        ]}
        actions={[
          { id: 'demo', label: 'Demo race', icon: Icons.mountain, onClick: () => go(`/race/${createRace(demoRace())}/setup/course`) },
          { id: 'import', label: 'Import', icon: Icons.upload, onClick: () => fileRef.current?.click() },
          { id: 'about', label: 'About', icon: Icons.info, onClick: () => setAbout(true) },
        ]}
      />
    </main>
  );
}
