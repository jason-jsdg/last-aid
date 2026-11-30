import { useMemo, useState } from 'react';
import { createLongRun, latestTemplate } from '../../engine/longrun';
import { buildCard } from '../../engine/race';
import { formatDuration } from '../../engine/time';
import { fromKm, fromM } from '../../engine/units';
import { getPosition, speak } from '../../state/device';
import { useStore } from '../../state/store';
import { DateTimeInput, Field, HMMInput, NumInput, Section } from '../kit';
import { go } from '../router';
import { Companion, Icons } from '../Companion';

const DURATIONS = [120, 180, 240, 300, 360];
const REFILLS = [0, 60, 90, 120];

export function LongRunNew() {
  const races = useStore((s) => s.races);
  const createRace = useStore((s) => s.createRace);
  const startRace = useStore((s) => s.startRace);
  const template = useMemo(() => latestTemplate(Object.values(races)), [races]);
  const metric = template?.units.system === 'metric';

  const day = new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(new Date());
  const [name, setName] = useState(`${day} long run`);
  const [duration, setDuration] = useState<number | undefined>(180);
  const [distance, setDistance] = useState<number | undefined>();
  const [gain, setGain] = useState<number | undefined>();
  const [refill, setRefill] = useState(0);
  const [later, setLater] = useState<number | undefined>();
  const [pos, setPos] = useState<{ lat: number; lon: number }>();
  const [locMsg, setLocMsg] = useState<string>();

  const build = (start: number) =>
    createLongRun({
      name,
      start,
      durationMin: duration ?? 120,
      distanceMi: distance,
      gainFt: gain,
      refillEveryMin: refill || undefined,
      lat: pos?.lat,
      lon: pos?.lon,
      template,
    });

  const startNow = () => {
    if (!duration) return;
    const r = build(Date.now());
    createRace(r);
    startRace(r.id);
    speak('Run started. Alarms are on.');
    go(`/race/${r.id}/run`);
  };

  const preview = useMemo(() => {
    const r = build(Date.now());
    return buildCard(r, 0, Date.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duration, distance, gain, refill, pos, template]);

  return (
    <main className="page has-companion">
      <header className="top">
        <h1>Long run</h1>
      </header>
      <p className="muted">
        Practice race-day fueling on a training run: same targets, alarms and card as a race, planned by time. Afterward, Review shows how your intake
        compared with your targets.
      </p>

      <Section title="The run">
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="field">
          <span className="field-label">How long</span>
          <div className="row gap wrap">
            {DURATIONS.map((d) => (
              <button key={d} className={`btn ${duration === d ? 'btn-primary' : ''}`} aria-pressed={duration === d} onClick={() => setDuration(d)}>
                {d / 60}h
              </button>
            ))}
            <div style={{ width: 110 }}>
              <HMMInput ariaLabel="Custom duration" value={duration} onChange={setDuration} placeholder="h:mm" />
            </div>
          </div>
        </div>
        <div className="field">
          <span className="field-label">Refill stops (car, loop or store)</span>
          <div className="row gap wrap">
            {REFILLS.map((m) => (
              <button key={m} className={`btn ${refill === m ? 'btn-primary' : ''}`} aria-pressed={refill === m} onClick={() => setRefill(m)}>
                {m ? `Every ${formatDuration(m)}` : 'None'}
              </button>
            ))}
          </div>
          <span className="field-hint">You carry enough to reach the next refill. With none, you carry everything for the whole run.</span>
        </div>
        <div className="grid2">
          <Field label={`Distance (${metric ? 'km' : 'mi'}, optional)`} hint="Leave empty to plan by time only">
            <NumInput value={distance} digits={1} toDisplay={metric ? (x) => x * 1.609344 : undefined} fromDisplay={metric ? fromKm : undefined} onChange={setDistance} />
          </Field>
          <Field label={`Climbing (${metric ? 'm' : 'ft'}, optional)`}>
            <NumInput value={gain} digits={0} toDisplay={metric ? (x) => x * 0.3048 : undefined} fromDisplay={metric ? fromM : undefined} onChange={setGain} />
          </Field>
        </div>
        <div className="field">
          <span className="field-label">Sunrise and sunset (optional)</span>
          <div className="row gap wrap">
            <button
              className="btn btn-sm"
              onClick={async () => {
                setLocMsg('Finding you…');
                const p = await getPosition(15000);
                setPos(p);
                setLocMsg(p ? 'Got it. Headlamp calls use sunrise and sunset here.' : 'No location. Headlamp calls are off for this run.');
              }}
            >
              Use my location
            </button>
            {locMsg && <span className="muted small">{locMsg}</span>}
          </div>
        </div>
      </Section>

      {preview && (
        <Section title="You'd carry">
          <ul className="carry">
            {preview.take.map((t) => (
              <li key={t.key}>
                <b>{t.text}</b>
              </li>
            ))}
          </ul>
          <p className="muted small">
            {template ? <>Food, targets and alarms from &ldquo;{template.name}&rdquo;. </> : <>Default food and targets. Change them after you create the run (Setup, Food + targets). </>}
            Sized for the slow case ({formatDuration(preview.prediction.slowMin)}{refill ? ' to the first refill' : ''}).
          </p>
        </Section>
      )}

      <section className="panel center">
        <button
          className="btn btn-xl btn-primary"
          disabled={!duration}
          onClick={startNow}
        >
          Start now
        </button>
        <details>
          <summary className="muted">Or plan it for later</summary>
          <Field label="Start">
            <DateTimeInput value={later} tz={template?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone} onChange={setLater} />
          </Field>
          <button
            className="btn"
            disabled={!duration || !later}
            onClick={() => {
              const r = build(later!);
              createRace(r);
              go(`/race/${r.id}/run`);
            }}
          >
            Save for later
          </button>
        </details>
      </section>
      <Companion
        label="Long run"
        sheetTitle="Long run"
        sheet={[
          { id: 'go', label: 'Start now', detail: duration ? `${formatDuration(duration)}${refill ? `, refill every ${formatDuration(refill)}` : ''}` : undefined, primary: true, onClick: startNow },
          { id: 'home', label: 'Not now', detail: 'Back to the home screen.', onClick: () => go('/') },
        ]}
        actions={[{ id: 'home', label: 'Home', icon: Icons.home, onClick: () => go('/') }]}
      />
    </main>
  );
}
