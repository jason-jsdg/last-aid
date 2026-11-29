// Course geometry: distances, elevation gain/loss, and splitting a track
// into sections between aid stations.

import type { AidStation, Profile, Section, TrackPoint } from './types';

const EARTH_RADIUS_MI = 3958.7613;

export function haversineMiles(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_MI * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function buildProfile(points: TrackPoint[]): Profile {
  const cumMiles: number[] = new Array(points.length);
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    if (i > 0) total += haversineMiles(points[i - 1], points[i]);
    cumMiles[i] = total;
  }
  return { points, cumMiles, totalMiles: total };
}

/**
 * Thin a profile so it stores compactly on the device. Keeps a point at
 * least every `stepMiles`, plus every local elevation extreme so climbs
 * are not flattened.
 */
export function downsampleProfile(profile: Profile, stepMiles = 0.03): Profile {
  const { points, cumMiles } = profile;
  if (points.length <= 2) return profile;
  const keep: number[] = [0];
  let lastMile = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const e0 = points[i - 1].eleFt, e1 = points[i].eleFt, e2 = points[i + 1].eleFt;
    const extreme =
      e0 !== undefined && e1 !== undefined && e2 !== undefined && ((e1 > e0 && e1 >= e2) || (e1 < e0 && e1 <= e2));
    if (cumMiles[i] - lastMile >= stepMiles || (extreme && cumMiles[i] - lastMile >= stepMiles / 4)) {
      keep.push(i);
      lastMile = cumMiles[i];
    }
  }
  keep.push(points.length - 1);
  return {
    points: keep.map((i) => points[i]),
    cumMiles: keep.map((i) => cumMiles[i]),
    totalMiles: profile.totalMiles,
  };
}

/**
 * Elevation gain and loss with a hysteresis threshold, which removes GPS
 * and DEM noise that otherwise inflates climbing totals.
 */
export function gainLoss(elevationsFt: number[], thresholdFt = 10): { gain: number; loss: number } {
  let gain = 0;
  let loss = 0;
  if (elevationsFt.length === 0) return { gain, loss };
  let ref = elevationsFt[0];
  for (const e of elevationsFt) {
    const d = e - ref;
    if (d >= thresholdFt) {
      gain += d;
      ref = e;
    } else if (d <= -thresholdFt) {
      loss += -d;
      ref = e;
    }
  }
  return { gain, loss };
}

/** Linear interpolation of elevation at a track mile. */
export function elevationAtMile(profile: Profile, mile: number): number | undefined {
  const { cumMiles, points } = profile;
  if (points.every((p) => p.eleFt === undefined)) return undefined;
  if (mile <= 0) return points[0].eleFt;
  if (mile >= profile.totalMiles) return points[points.length - 1].eleFt;
  let lo = 0, hi = cumMiles.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cumMiles[mid] <= mile) lo = mid;
    else hi = mid;
  }
  const a = points[lo], b = points[hi];
  if (a.eleFt === undefined || b.eleFt === undefined) return a.eleFt ?? b.eleFt;
  const span = cumMiles[hi] - cumMiles[lo];
  const t = span > 0 ? (mile - cumMiles[lo]) / span : 0;
  return a.eleFt + (b.eleFt - a.eleFt) * t;
}

/** Position along the track at a track mile. */
export function positionAtMile(profile: Profile, mile: number): { lat: number; lon: number } {
  const { cumMiles, points } = profile;
  if (mile <= 0) return points[0];
  if (mile >= profile.totalMiles) return points[points.length - 1];
  let lo = 0, hi = cumMiles.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cumMiles[mid] <= mile) lo = mid;
    else hi = mid;
  }
  const span = cumMiles[hi] - cumMiles[lo];
  const t = span > 0 ? (mile - cumMiles[lo]) / span : 0;
  return {
    lat: points[lo].lat + (points[hi].lat - points[lo].lat) * t,
    lon: points[lo].lon + (points[hi].lon - points[lo].lon) * t,
  };
}

/**
 * Find where a coordinate sits on the track, searching forward from
 * `fromMile`. Prefers the first close pass, which handles out-and-back and
 * loop courses that revisit the same spot.
 */
export function snapToTrack(
  profile: Profile,
  pos: { lat: number; lon: number },
  fromMile = 0,
  closeMiles = 0.25,
): { mile: number; offTrackMiles: number } {
  const { points, cumMiles } = profile;
  let best = { mile: fromMile, offTrackMiles: Infinity };
  let inClosePass = false;
  for (let i = 0; i < points.length; i++) {
    if (cumMiles[i] < fromMile) continue;
    const d = haversineMiles(points[i], pos);
    if (d < best.offTrackMiles) {
      best = { mile: cumMiles[i], offTrackMiles: d };
      if (d <= closeMiles) inClosePass = true;
    } else if (inClosePass && d > closeMiles) {
      break; // we passed the closest point of the first close pass
    }
  }
  return best;
}

/** Ratio between GPX distance and the official mile markers. */
export function trackScale(profile: Profile | undefined, stations: AidStation[]): number {
  if (!profile) return 1;
  const last = stations.reduce((m, s) => Math.max(m, s.mile), 0);
  if (last <= 0) return 1;
  return profile.totalMiles / last;
}

export interface SectionGeometry {
  miles: number;
  gainFt: number;
  lossFt: number;
  highPointFt?: number;
  lowPointFt?: number;
}

/** Gain, loss and extremes between two official mile markers. */
export function sectionGeometry(
  profile: Profile | undefined,
  scale: number,
  fromMile: number,
  toMile: number,
  thresholdFt = 10,
): SectionGeometry {
  const miles = Math.max(0, toMile - fromMile);
  if (!profile) return { miles, gainFt: 0, lossFt: 0 };
  const a = fromMile * scale;
  const b = toMile * scale;
  const eles: number[] = [];
  const startEle = elevationAtMile(profile, a);
  if (startEle !== undefined) eles.push(startEle);
  for (let i = 0; i < profile.points.length; i++) {
    const m = profile.cumMiles[i];
    if (m > a && m < b) {
      const e = profile.points[i].eleFt;
      if (e !== undefined) eles.push(e);
    }
  }
  const endEle = elevationAtMile(profile, b);
  if (endEle !== undefined) eles.push(endEle);
  if (eles.length === 0) return { miles, gainFt: 0, lossFt: 0 };
  const { gain, loss } = gainLoss(eles, thresholdFt);
  return {
    miles,
    gainFt: Math.round(gain),
    lossFt: Math.round(loss),
    highPointFt: Math.round(Math.max(...eles)),
    lowPointFt: Math.round(Math.min(...eles)),
  };
}

/**
 * Build sections between consecutive stations (sorted by mile). Manual
 * overrides and water sources on existing sections are preserved.
 */
export function buildSections(
  profile: Profile | undefined,
  stations: AidStation[],
  existing: Section[] = [],
): Section[] {
  const sorted = [...stations].sort((x, y) => x.mile - y.mile);
  const scale = trackScale(profile, sorted);
  const out: Section[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const from = sorted[i];
    const to = sorted[i + 1];
    const g = sectionGeometry(profile, scale, from.mile, to.mile);
    const prev = existing.find((s) => s.fromId === from.id && s.toId === to.id);
    out.push({
      fromId: from.id,
      toId: to.id,
      miles: Math.round(g.miles * 100) / 100,
      gainFt: g.gainFt,
      lossFt: g.lossFt,
      highPointFt: g.highPointFt,
      lowPointFt: g.lowPointFt,
      waterSourcesMi: prev?.waterSourcesMi,
      goalMinutesOverride: prev?.goalMinutesOverride,
      gainOverrideFt: prev?.gainOverrideFt,
      lossOverrideFt: prev?.lossOverrideFt,
      highPointOverrideFt: prev?.highPointOverrideFt,
    });
  }
  return out;
}

/** Effective values for a section, with manual overrides applied. */
export function sectionGain(s: Section): number {
  return s.gainOverrideFt ?? s.gainFt;
}
export function sectionLoss(s: Section): number {
  return s.lossOverrideFt ?? s.lossFt;
}
export function sectionHighPoint(s: Section): number | undefined {
  return s.highPointOverrideFt ?? s.highPointFt;
}

/** Fill in missing station coordinates and elevation from the track. */
export function enrichStationsFromTrack(profile: Profile, stations: AidStation[]): AidStation[] {
  const scale = trackScale(profile, stations);
  return stations.map((s) => {
    const pos = positionAtMile(profile, s.mile * scale);
    return {
      ...s,
      lat: s.lat ?? round(pos.lat, 6),
      lon: s.lon ?? round(pos.lon, 6),
      elevationFt: s.elevationFt ?? roundOpt(elevationAtMile(profile, s.mile * scale)),
    };
  });
}

function round(x: number, d: number) {
  const f = 10 ** d;
  return Math.round(x * f) / f;
}
function roundOpt(x: number | undefined) {
  return x === undefined ? undefined : Math.round(x);
}
