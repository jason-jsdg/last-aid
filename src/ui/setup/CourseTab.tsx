import { useMemo, useState } from 'react';
import { importGpx } from '../../engine/setup';
import { sampleGpx } from '../../engine/sample';
import { sortedStations } from '../../engine/race';
import type { Race } from '../../engine/types';
import { fmtDist, fmtElev, fmtGain } from '../../engine/units';
import { download } from '../../state/device';
import { useStore } from '../../state/store';
import { DateTimeInput, Field, Section, Toggle } from '../kit';
import { ElevationProfile } from '../ElevationProfile';

export function CourseTab({ race }: { race: Race }) {
  const update = useStore((s) => s.update);
  const u = race.units.system;
  const [msg, setMsg] = useState<string>();
  const [err, setErr] = useState<string>();
  const [fromWpts, setFromWpts] = useState(race.stations.length === 0);
  const zones = useMemo(() => {
    try {
      return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
    } catch {
      return [];
    }
  }, []);
  const totals = race.sections.reduce(
    (a, s) => ({ mi: a.mi + s.miles, gain: a.gain + (s.gainOverrideFt ?? s.gainFt), loss: a.loss + (s.lossOverrideFt ?? s.lossFt) }),
    { mi: 0, gain: 0, loss: 0 },
  );

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setErr(undefined);
    setMsg(undefined);
    try {
      const text = await file.text();
      const res = importGpx(race, text, { stationsFromWaypoints: fromWpts });
      update(race.id, () => res.race);
      setMsg(
        `Imported ${res.pointCount.toLocaleString()} track points, ${fmtDist(res.totalMiles, u)}.` +
          (res.stationsCreated ? ` Created ${res.stationsCreated} stations${res.waypointCount ? ' from waypoints' : ''}. Check them in Aid stations.` : ' Kept your aid stations.'),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <>
      <Section title="Race">
        <div className="grid2">
          <Field label="Name">
            <input value={race.name} onChange={(e) => update(race.id, (r) => ({ ...r, name: e.target.value }))} />
          </Field>
          <Field label="Time zone" hint="Times on the card are shown in this zone.">
            <input list="tz-list" value={race.timezone} onChange={(e) => update(race.id, (r) => ({ ...r, timezone: e.target.value }))} />
            <datalist id="tz-list">
              {zones.map((z) => (
                <option key={z} value={z} />
              ))}
            </datalist>
          </Field>
          <Field label="Start">
            <DateTimeInput value={race.start} tz={race.timezone} onChange={(v) => v && update(race.id, (r) => ({ ...r, start: v }))} />
          </Field>
        </div>
      </Section>

      <Section title="Course GPX">
        <p className="muted">
          Import the course GPX. Last Aid computes distance, climbing, descent and high point for each section between aid stations. The track stays on
          your phone.
        </p>
        <div className="row wrap gap">
          <label className="btn btn-primary file-btn">
            Import GPX
            <input type="file" accept=".gpx,application/gpx+xml,application/xml,text/xml" onChange={(e) => onFile(e.target.files?.[0])} />
          </label>
          <button className="btn" onClick={() => download('sample-course.gpx', sampleGpx(), 'application/gpx+xml')}>
            Download sample GPX
          </button>
        </div>
        <Toggle checked={fromWpts} onChange={setFromWpts} label="Create aid stations from GPX waypoints (replaces the current list)" />
        {msg && <p className="ok-text">{msg}</p>}
        {err && <p className="bad-text">{err}</p>}
        {race.profile ? (
          <>
            <div className="stats">
              <div>
                <b>{fmtDist(race.profile.totalMiles, u)}</b>
                <span>GPX distance</span>
              </div>
              <div>
                <b>{fmtGain(totals.gain, u)}</b>
                <span>climbing</span>
              </div>
              <div>
                <b>-{fmtElev(totals.loss, u)}</b>
                <span>descent</span>
              </div>
              <div>
                <b>{race.sections.length}</b>
                <span>sections</span>
              </div>
            </div>
            <ElevationProfile race={race} />
            <button
              className="btn btn-sm"
              onClick={() => {
                if (confirm('Remove the GPX track? Aid stations stay, but climbing data is lost.'))
                  update(race.id, (r) => ({ ...r, profile: undefined }));
              }}
            >
              Remove GPX
            </button>
          </>
        ) : (
          <p className="muted">
            No GPX yet. You can still enter aid stations by hand and type each section&rsquo;s climbing in Aid stations. {sortedStations(race).length} stations so far.
          </p>
        )}
      </Section>
    </>
  );
}
