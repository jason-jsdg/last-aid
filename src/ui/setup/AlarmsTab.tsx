import { doseFor, KIND_LABEL } from '../../engine/alarms';
import type { AlarmConfig, AlarmKind, Race } from '../../engine/types';
import { notify, requestNotifications, speak, vibrate } from '../../state/device';
import { useStore } from '../../state/store';
import { Field, NumInput, Section, Toggle } from '../kit';

const PRESETS = [20, 30, 40];

export function AlarmsTab({ race }: { race: Race }) {
  const update = useStore((s) => s.update);
  const a = race.alarms;
  const setA = (p: Partial<Race['alarms']>) => update(race.id, (r) => ({ ...r, alarms: { ...r.alarms, ...p } }));
  const setKind = (k: AlarmKind, p: Partial<AlarmConfig>) => setA({ alarms: a.alarms.map((x) => (x.kind === k ? { ...x, ...p } : x)) });

  return (
    <>
      <Section title="Intake alarms">
        <p className="muted small">
          Alarms start when you tap Leaving and pause while you are at an aid station or sleeping. Each alarm says the dose for its interval, worked
          out from your hourly targets.
        </p>
        <Toggle checked={a.shared} onChange={(v) => setA({ shared: v })} label="One shared alarm for everything" />
        {a.shared && (
          <IntervalPicker value={a.sharedIntervalMin} onChange={(v) => setA({ sharedIntervalMin: v })} label="Shared interval (min)" />
        )}
        <div className="alarm-cards">
          {a.alarms.map((cfg) => {
            const dose = doseFor(race, cfg.kind);
            return (
              <div key={cfg.kind} className={`alarm-card kind-${cfg.kind}`}>
                <div className="row between">
                  <Toggle checked={cfg.enabled} onChange={(v) => setKind(cfg.kind, { enabled: v })} label={<b>{KIND_LABEL[cfg.kind]}</b>} />
                  <button className="btn btn-sm" onClick={() => vibrate(cfg.vibration)}>
                    Feel it
                  </button>
                </div>
                {!a.shared && <IntervalPicker value={cfg.intervalMin} onChange={(v) => setKind(cfg.kind, { intervalMin: v })} label="Every (min)" />}
                <p className="dose-preview">{dose.text}</p>
                <Field label="Vibration pattern (ms on, off, on…)">
                  <input
                    defaultValue={cfg.vibration.join(', ')}
                    onBlur={(e) => {
                      const v = e.target.value.split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
                      if (v.length) setKind(cfg.kind, { vibration: v });
                    }}
                  />
                </Field>
              </div>
            );
          })}
        </div>
        <Toggle checked={a.carryMissed} onChange={(v) => setA({ carryMissed: v })} label="Add a skipped dose to the next alarm" />
        <Toggle checked={a.speak} onChange={(v) => setA({ speak: v })} label="Read alarms aloud" />
        <Field label="Snooze (min)">
          <NumInput value={a.snoozeMin} digits={0} onChange={(v) => v && setA({ snoozeMin: v })} />
        </Field>
      </Section>

      <Section title="Test">
        <div className="row wrap gap">
          <button
            className="btn"
            onClick={async () => {
              const p = await requestNotifications();
              if (p !== 'granted') alert(p === 'unsupported' ? 'This browser has no notifications.' : 'Notifications are blocked. Allow them in your browser or phone settings.');
              else setTimeout(() => notify('Last Aid test', doseFor(race, 'carbs').text, { vibrate: [400, 150, 400], tag: 'test' }), 5000);
            }}
          >
            Test notification in 5 s
          </button>
          <button className="btn" onClick={() => speak(doseFor(race, 'carbs').speech)}>
            Test voice
          </button>
        </div>
        <p className="muted small">
          Lock the phone after tapping the test and check it shows on the lock screen and on your watch. See the Pre-race checklist for the full
          airplane-mode test.
        </p>
      </Section>
    </>
  );
}

function IntervalPicker({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="row gap wrap">
        {PRESETS.map((p) => (
          <button key={p} className={`btn btn-sm ${value === p ? 'btn-primary' : ''}`} onClick={() => onChange(p)} aria-pressed={value === p}>
            {p}
          </button>
        ))}
        <NumInput className="short" ariaLabel={`${label} custom`} value={value} digits={0} onChange={(v) => v && v > 0 && onChange(v)} />
      </div>
    </div>
  );
}
