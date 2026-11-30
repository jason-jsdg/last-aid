// Pre-race setup helpers: GPX import, station snapping, section rebuilds.

import { buildProfile, buildSections, downsampleProfile, elevationAtMile, enrichStationsFromTrack, snapToTrack } from './course';
import { newRace, uid } from './defaults';
import { tzOffsetMin, zonedInputToUtc } from './time';
import { parseGpx } from './gpx';
import { sampleGpx, sampleRaceShell, sampleStations } from './sample';
import type { AidStation, Race, StationType } from './types';

export function guessType(name: string, i: number, n: number): StationType {
  if (i === 0) return 'start';
  if (i === n - 1) return 'finish';
  const s = name.toLowerCase();
  if (/sleep|bivy|cot|camp/.test(s)) return 'sleep';
  if (/drop/.test(s)) return 'dropbag';
  if (/water|spring|cache/.test(s)) return 'water';
  return 'full';
}

/** Recompute sections and fill station coordinates after any course change. */
export function rebuild(race: Race): Race {
  const stations = race.profile ? enrichStationsFromTrack(race.profile, race.stations) : race.stations;
  const sorted = [...stations].sort((a, b) => a.mile - b.mile);
  return { ...race, stations: sorted, sections: buildSections(race.profile, sorted, race.sections) };
}

export interface GpxImportResult {
  race: Race;
  pointCount: number;
  waypointCount: number;
  stationsCreated: number;
  totalMiles: number;
}

export function importGpx(race: Race, xml: string, opts: { stationsFromWaypoints?: boolean } = {}): GpxImportResult {
  const gpx = parseGpx(xml);
  const full = buildProfile(gpx.points);
  const profile = downsampleProfile(full);
  let stations = race.stations;
  let created = 0;
  const useWpts = opts.stationsFromWaypoints ?? race.stations.length === 0;
  if (useWpts && gpx.waypoints.length) {
    // Waypoints are usually listed in course order: snap them forward one by
    // one. If that fails (a waypoint ends up far off the track), sort by
    // where each one first touches the track and try again.
    const sequential = (list: typeof gpx.waypoints) => {
      let from = 0;
      return list.map((w) => {
        const s = snapToTrack(full, w, from);
        from = s.mile;
        return { w, mile: s.mile, off: s.offTrackMiles };
      });
    };
    const near = gpx.waypoints.filter((w) => snapToTrack(full, w, 0).offTrackMiles < 1);
    let ordered = sequential(near);
    if (ordered.some((x) => x.off > 0.5)) {
      const sorted = [...near].sort((a, b) => snapToTrack(full, a, 0).mile - snapToTrack(full, b, 0).mile);
      ordered = sequential(sorted);
    }
    stations = ordered.map((x, i) => ({
      id: uid('st'),
      name: x.w.name,
      mile: Math.round(x.mile * 10) / 10,
      lat: x.w.lat,
      lon: x.w.lon,
      elevationFt: x.w.eleFt !== undefined ? Math.round(x.w.eleFt) : roundOpt(elevationAtMile(full, x.mile)),
      type: guessType(x.w.name, i, ordered.length),
    }));
    created = stations.length;
  }
  if (!stations.length) {
    stations = [
      { id: uid('st'), name: 'Start', mile: 0, type: 'start' },
      { id: uid('st'), name: 'Finish', mile: Math.round(full.totalMiles * 10) / 10, type: 'finish' },
    ];
    created = 2;
  }
  const next = rebuild({
    ...race,
    name: race.name === 'New race' && gpx.name ? gpx.name : race.name,
    profile,
    stations,
    sections: created ? [] : race.sections,
  });
  return { race: next, pointCount: gpx.points.length, waypointCount: gpx.waypoints.length, stationsCreated: created, totalMiles: full.totalMiles };
}

export function addStation(race: Race, partial: Partial<AidStation> & { name: string; mile: number }): Race {
  const st: AidStation = { id: uid('st'), type: 'full', ...partial };
  return rebuild({ ...race, stations: [...race.stations, st] });
}

export function demoRace(start = nextSaturday6am('America/Phoenix')): Race {
  const shell = sampleRaceShell(start);
  const withStations = { ...shell, stations: sampleStations(start) };
  return importGpx(withStations, sampleGpx(), { stationsFromWaypoints: false }).race;
}


function roundOpt(x: number | undefined) {
  return x === undefined ? undefined : Math.round(x);
}

/** A new race that starts from the runner's latest food, rates, alarms and condition profile. */
export function raceFromTemplate(template: Race | undefined, now = Date.now()): Race {
  const r = newRace();
  r.start = nextSaturday6am(template?.timezone ?? r.timezone, now);
  if (!template) return r;
  return {
    ...r,
    foods: structuredClone(template.foods),
    targets: structuredClone(template.targets),
    capacity: structuredClone(template.capacity),
    alarms: structuredClone(template.alarms),
    units: structuredClone(template.units),
    gear: structuredClone(template.gear),
    conditions: template.conditions ? structuredClone(template.conditions) : r.conditions,
    timezone: template.timezone,
  };
}

/** Quick course without a GPX: total distance, climbing and aid station miles. */
export function quickCourse(race: Race, totalMiles: number, gainFt: number, aidMiles: number[]): Race {
  const miles = [...new Set(aidMiles.filter((m) => m > 0 && m < totalMiles))].sort((a, b) => a - b);
  const all = [0, ...miles, totalMiles];
  const stations: AidStation[] = all.map((m, i) => ({
    id: uid('st'),
    name: i === 0 ? 'Start' : i === all.length - 1 ? 'Finish' : `Aid ${i}`,
    mile: Math.round(m * 10) / 10,
    type: i === 0 ? 'start' : i === all.length - 1 ? 'finish' : 'full',
  }));
  const base = rebuild({ ...race, profile: undefined, stations, sections: [] });
  // Spread the climbing by distance.
  return {
    ...base,
    sections: base.sections.map((s) => ({ ...s, gainOverrideFt: Math.round((gainFt * s.miles) / totalMiles), lossOverrideFt: Math.round((gainFt * s.miles) / totalMiles) })),
  };
}

/** Next Saturday at 6:00 in the given time zone (a sensible default race start). */
export function nextSaturday6am(tz: string, now = Date.now()): number {
  const local = new Date(now + tzOffsetMin(now, tz) * 60_000);
  const add = ((6 - local.getUTCDay() + 7) % 7) || 7;
  const d = new Date(local.getTime() + add * 86_400_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return zonedInputToUtc(`${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T06:00`, tz);
}
