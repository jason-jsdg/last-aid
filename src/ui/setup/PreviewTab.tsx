import { useMemo, useState } from 'react';
import { buildCard, goalPlan, sortedStations } from '../../engine/race';
import type { Race } from '../../engine/types';
import { CardView } from '../CardView';
import { DateTimeInput, Empty, Field, Section } from '../kit';

/** Try the Aid Station Card with fake arrival times (spec phase 0). */
export function PreviewTab({ race }: { race: Race }) {
  const st = sortedStations(race);
  const plan = goalPlan(race);
  const [index, setIndex] = useState(0);
  const planned = plan.stations[index]?.plannedArrival ?? race.start;
  const [arrival, setArrival] = useState<number | undefined>();
  const [stopMin, setStopMin] = useState(10);
  const arr = arrival ?? planned;
  const card = useMemo(() => (st.length > 1 ? buildCard(race, index, index === 0 ? arr : arr + stopMin * 60_000, index === 0 ? undefined : arr) : undefined), [race, index, arr, stopMin, st.length]);
  const [checks, setChecks] = useState<string[]>([]);

  if (st.length < 2) return <Empty>Add a start and finish (and some aid stations) first.</Empty>;
  return (
    <>
      <Section title="Try the card">
        <p className="muted small">Pick a station and a pretend arrival time to see what the card would say. Nothing is logged.</p>
        <div className="grid3">
          <Field label="At station">
            <select
              value={index}
              onChange={(e) => {
                setIndex(Number(e.target.value));
                setArrival(undefined);
                setChecks([]);
              }}
            >
              {st.slice(0, -1).map((s, i) => (
                <option key={s.id} value={i}>
                  {s.name} (mile {s.mile.toFixed(1)})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Arrival time" hint="Defaults to the planned arrival">
            <DateTimeInput value={arr} tz={race.timezone} onChange={(v) => setArrival(v)} />
          </Field>
          <Field label="Minutes at the station">
            <select value={stopMin} onChange={(e) => setStopMin(Number(e.target.value))}>
              {[0, 5, 10, 20, 30, 60, 120].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="row gap wrap">
          {[-60, -30, 30, 60, 120].map((d) => (
            <button key={d} className="btn btn-sm" onClick={() => setArrival(arr + d * 60_000)}>
              {d > 0 ? '+' : ''}
              {d} min
            </button>
          ))}
          <button className="btn btn-sm" onClick={() => setArrival(undefined)}>
            On plan
          </button>
        </div>
      </Section>
      {card && <CardView race={race} card={card} checked={checks} onToggle={(k) => setChecks((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]))} />}
    </>
  );
}
