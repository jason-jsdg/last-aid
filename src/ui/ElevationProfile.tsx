import { sortedStations } from '../engine/race';
import { trackScale } from '../engine/course';
import type { Race } from '../engine/types';
import { fmtElev } from '../engine/units';

/** Small elevation profile with aid station markers. */
export function ElevationProfile({ race, height = 140 }: { race: Race; height?: number }) {
  const p = race.profile;
  if (!p || p.points.every((x) => x.eleFt === undefined)) return null;
  const W = 1000;
  const H = height;
  const pad = 4;
  const eles = p.points.map((x) => x.eleFt ?? 0);
  const min = Math.min(...eles);
  const max = Math.max(...eles);
  const span = Math.max(1, max - min);
  const step = Math.max(1, Math.floor(p.points.length / 800));
  const pts: string[] = [];
  for (let i = 0; i < p.points.length; i += step) {
    const x = (p.cumMiles[i] / p.totalMiles) * W;
    const y = H - pad - ((eles[i] - min) / span) * (H - 2 * pad - 14);
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  const area = `0,${H} ${pts.join(' ')} ${W},${H}`;
  const scale = trackScale(p, race.stations);
  const st = sortedStations(race);
  return (
    <figure className="profile">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Elevation profile from ${fmtElev(min, race.units.system)} to ${fmtElev(max, race.units.system)}`}>
        <polygon points={area} className="profile-area" />
        <polyline points={pts.join(' ')} className="profile-line" vectorEffect="non-scaling-stroke" />
        {st.map((s) => {
          const x = ((s.mile * scale) / p.totalMiles) * W;
          return <line key={s.id} x1={x} x2={x} y1={0} y2={H} className={`profile-station type-${s.type}`} vectorEffect="non-scaling-stroke" />;
        })}
      </svg>
      <figcaption className="muted small">
        {fmtElev(min, race.units.system)} to {fmtElev(max, race.units.system)}. Lines mark aid stations.
      </figcaption>
    </figure>
  );
}
