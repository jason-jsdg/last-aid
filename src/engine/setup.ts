// Pre-race setup helpers: GPX import, station snapping, section rebuilds.

import { buildProfile, buildSections, downsampleProfile, elevationAtMile, enrichStationsFromTrack, snapToTrack } from './course';
import { uid } from './defaults';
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

export function demoRace(start = nextSaturday6am()): Race {
  const shell = sampleRaceShell(start);
  const withStations = { ...shell, stations: sampleStations(start) };
  return importGpx(withStations, sampleGpx(), { stationsFromWaypoints: false }).race;
}

function nextSaturday6am(): number {
  const d = new Date();
  d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7 || 7));
  // 6am Phoenix = 13:00 UTC
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 13, 0);
}

function roundOpt(x: number | undefined) {
  return x === undefined ? undefined : Math.round(x);
}
