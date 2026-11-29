import { useState } from 'react';
import { uid } from '../../engine/defaults';
import { goalPlan, sortedStations } from '../../engine/race';
import { sunDays } from '../../engine/sun';
import { formatClock, formatDayClock } from '../../engine/time';
import type { CustomGearRule, GearCondition, Race } from '../../engine/types';
import { fmtTemp } from '../../engine/units';
import { fetchForecast } from '../../state/device';
import { useStore } from '../../state/store';
import { Field, NumInput, Section, TempInput, tempUnit, Toggle } from '../kit';

const COND_LABEL: Record<GearCondition, string> = {
  dark: 'Any darkness',
  dark_duration_over: 'Darkness longer than (h)',
  temp_below: 'Colder than (°F)',
  rain: 'Rain chance at least (%)',
  ends_in_sun_after_night: 'Sun comes up during the section',
  always: 'Every section',
};

export function GearTab({ race }: { race: Race }) {
  const update = useStore((s) => s.update);
  const u = race.units.system;
  const g = race.gear;
  const setGear = (p: Partial<Race['gear']>) => update(race.id, (r) => ({ ...r, gear: { ...r.gear, ...p } }));
  const setRule = (id: string, p: Partial<CustomGearRule>) => setGear({ custom: g.custom.map((c) => (c.id === id ? { ...c, ...p } : c)) });

  return (
    <>
      <Section title="Gear rules">
        <p className="muted small">Suggestions, not orders. You have the final say on the card.</p>
        <div className="grid3">
          <Field label="Darkness means">
            <select value={g.darkMode} onChange={(e) => setGear({ darkMode: e.target.value as 'sunset' | 'civil' })}>
              <option value="sunset">Sunset to sunrise</option>
              <option value="civil">Civil dusk to civil dawn</option>
            </select>
          </Field>
          <Field label={`Jacket below (${tempUnit(u)})`}>
            <TempInput units={u} value={g.jacketBelowF} onChange={(v) => v !== undefined && setGear({ jacketBelowF: v })} />
          </Field>
          <Field label={`Gloves + hat below (${tempUnit(u)})`}>
            <TempInput units={u} value={g.glovesHatBelowF} onChange={(v) => v !== undefined && setGear({ glovesHatBelowF: v })} />
          </Field>
          <Field label="Spare battery when dark for (h)">
            <NumInput value={g.spareBatteryDarkHours} digits={1} onChange={(v) => v !== undefined && setGear({ spareBatteryDarkHours: v })} />
          </Field>
          <Field label="Headlamp only briefly if dawn within (min)">
            <NumInput value={g.headlampShortMin} digits={0} onChange={(v) => v !== undefined && setGear({ headlampShortMin: v })} />
          </Field>
          <Field label="Rain shell when rain chance ≥ (%)">
            <NumInput value={g.rainProbPct} digits={0} onChange={(v) => v !== undefined && setGear({ rainProbPct: v })} />
          </Field>
          <Field label="Temperature drop per 1000 ft (°F)">
            <NumInput value={g.lapseRateFPer1000} digits={1} onChange={(v) => v !== undefined && setGear({ lapseRateFPer1000: v })} />
          </Field>
        </div>
        <Toggle checked={g.spareBatteryAfterMidnight} onChange={(v) => setGear({ spareBatteryAfterMidnight: v })} label="Spare battery whenever the slow case runs past midnight" />
        <Toggle checked={g.sunProtection} onChange={(v) => setGear({ sunProtection: v })} label="Suggest sunglasses and sun protection when a night section ends in daylight" />

        <h3>Your own rules</h3>
        {g.custom.map((c) => (
          <div key={c.id} className="grid4 band">
            <Field label="Item">
              <input value={c.item} onChange={(e) => setRule(c.id, { item: e.target.value })} />
            </Field>
            <Field label="When">
              <select value={c.condition} onChange={(e) => setRule(c.id, { condition: e.target.value as GearCondition })}>
                {Object.entries(COND_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Threshold">
              <NumInput value={c.threshold} digits={1} onChange={(v) => setRule(c.id, { threshold: v })} />
            </Field>
            <Field label="On">
              <div className="row gap">
                <Toggle checked={c.enabled} onChange={(v) => setRule(c.id, { enabled: v })} label="" />
                <button className="btn btn-sm btn-danger" aria-label={`Remove ${c.item}`} onClick={() => setGear({ custom: g.custom.filter((x) => x.id !== c.id) })}>
                  ✕
                </button>
              </div>
            </Field>
          </div>
        ))}
        <button className="btn btn-sm" onClick={() => setGear({ custom: [...g.custom, { id: uid('gear'), item: 'Reflective vest', condition: 'dark', enabled: true }] })}>
          + Add rule
        </button>
      </Section>

      <WeatherSection race={race} />
      <SunTimes race={race} />
    </>
  );
}

function WeatherSection({ race }: { race: Race }) {
  const update = useStore((s) => s.update);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string>();
  const st = sortedStations(race).filter((s) => s.lat !== undefined && s.lon !== undefined);
  const plan = goalPlan(race);
  const end = Math.max(race.start + 36 * 3_600_000, ...plan.stations.map((p) => p.plannedDeparture)) + 24 * 3_600_000;
  const fetchedAt = race.forecasts[0]?.fetchedAt;
  const daysAway = (race.start - Date.now()) / 86_400_000;

  const run = async () => {
    setBusy(true);
    setMsg(undefined);
    try {
      const from = Math.max(Date.now() - 86_400_000, race.start - 86_400_000);
      const to = Math.min(end, Date.now() + 15 * 86_400_000);
      if (to <= from) throw new Error('The race window is more than 16 days away. Forecasts only reach about 16 days out.');
      const res = await fetchForecast(st.map((s) => ({ lat: s.lat!, lon: s.lon! })), from, to);
      const now = Date.now();
      update(race.id, (r) => ({ ...r, forecasts: st.map((s, i) => ({ stationId: s.id, fetchedAt: now, hours: res[i] ?? [] })) }));
      setMsg(`Saved hourly forecasts for ${st.length} stations.`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Weather (optional)">
      <p className="muted small">
        Downloads an hourly forecast for each aid station from Open-Meteo and stores it on your phone. Needs internet, so do it the night before. It
        sends the station coordinates to Open-Meteo. During the race the forecast gets stale, so treat it as rough.
      </p>
      <div className="row wrap gap">
        <button className="btn btn-primary" disabled={busy || !st.length} onClick={run}>
          {busy ? 'Downloading…' : race.forecasts.length ? 'Refresh forecast' : 'Download forecast'}
        </button>
        {race.forecasts.length > 0 && (
          <button className="btn" onClick={() => update(race.id, (r) => ({ ...r, forecasts: [] }))}>
            Clear forecast
          </button>
        )}
      </div>
      {!st.length && <p className="warn-text">Stations need coordinates first (import a GPX).</p>}
      {daysAway > 16 && <p className="muted small">The race is {Math.round(daysAway)} days away. Forecasts reach about 16 days.</p>}
      {fetchedAt && <p className="muted small">Last downloaded {formatDayClock(fetchedAt, race.timezone)}.</p>}
      {msg && <p>{msg}</p>}
      {race.forecasts.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Station</th>
                <th>Planned arrival</th>
                <th>Temp then</th>
                <th>Rain</th>
              </tr>
            </thead>
            <tbody>
              {sortedStations(race).map((s) => {
                const f = race.forecasts.find((x) => x.stationId === s.id);
                const at = plan.stations.find((p) => p.stationId === s.id)?.plannedArrival;
                const h = f && at !== undefined ? f.hours.reduce<(typeof f.hours)[number] | undefined>((best, x) => (!best || Math.abs(x.time - at) < Math.abs(best.time - at) ? x : best), undefined) : undefined;
                const near = h && at !== undefined && Math.abs(h.time - at) < 2 * 3_600_000;
                return (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    <td>{at !== undefined ? formatDayClock(at, race.timezone) : ''}</td>
                    <td>{near ? fmtTemp(h!.tempF, race.units.system) : <span className="muted">n/a</span>}</td>
                    <td>{near ? `${h!.precipProb}%` : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

function SunTimes({ race }: { race: Race }) {
  const plan = goalPlan(race);
  const st = sortedStations(race).filter((s) => s.lat !== undefined && s.lon !== undefined);
  if (!st.length) return null;
  return (
    <Section title="Sun times">
      <p className="muted small">Calculated on the phone, no internet needed. Shown for the day of your planned arrival at each station.</p>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Station</th>
              <th>Day</th>
              <th>Dawn</th>
              <th>Sunrise</th>
              <th>Sunset</th>
              <th>Dusk</th>
            </tr>
          </thead>
          <tbody>
            {st.map((s) => {
              const at = plan.stations.find((p) => p.stationId === s.id)?.plannedArrival ?? race.start;
              const days = sunDays(s.lat!, s.lon!, at, at);
              const d = days.reduce((best, x) => (Math.abs(x.date - at) < Math.abs(best.date - at) ? x : best), days[0]);
              const f = (t?: number) => (t ? formatClock(t, race.timezone) : 'n/a');
              return (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td>{new Intl.DateTimeFormat('en-US', { timeZone: race.timezone, weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(at))}</td>
                  <td>{f(d.dawn)}</td>
                  <td>{f(d.sunrise)}</td>
                  <td>{f(d.sunset)}</td>
                  <td>{f(d.dusk)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
