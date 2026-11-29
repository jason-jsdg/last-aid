// A synthetic 100-mile course used as a demo race and as a test fixture.
// The terrain and names are made up.

import { newRace, uid } from './defaults';
import type { AidStation, Race, StationType } from './types';

const FT_TO_M = 0.3048;

export const SAMPLE_STATIONS: { name: string; mile: number; type: StationType; cutoffH?: number }[] = [
  { name: 'Start: Juniper Flat', mile: 0, type: 'start' },
  { name: 'Coyote Wash', mile: 9.6, type: 'water' },
  { name: 'Granite Saddle', mile: 21.3, type: 'full', cutoffH: 8 },
  { name: 'Mesquite Spring', mile: 31.8, type: 'full' },
  { name: 'Lone Pine Camp', mile: 44.2, type: 'dropbag', cutoffH: 17 },
  { name: 'Red Bluff', mile: 52.9, type: 'water' },
  { name: 'Hawk Ridge', mile: 63.5, type: 'full', cutoffH: 25 },
  { name: 'Cinder Hut', mile: 72.0, type: 'sleep' },
  { name: 'Dry Fork', mile: 84.7, type: 'water' },
  { name: 'Cactus Gate', mile: 92.3, type: 'full', cutoffH: 33 },
  { name: 'Finish: Juniper Flat', mile: 100.4, type: 'finish', cutoffH: 36 },
];

/** Elevation in feet at a course mile: rolling hills with two big climbs. */
export function sampleElevationFt(mile: number): number {
  const base = 4200;
  const big1 = 2800 * Math.exp(-(((mile - 21) / 5) ** 2));
  const big2 = 3200 * Math.exp(-(((mile - 64) / 6) ** 2));
  const rolling = 350 * Math.sin(mile / 1.7) + 180 * Math.sin(mile / 0.6 + 1);
  return base + big1 + big2 + rolling;
}

/** Point along a loop-ish path at a course mile. */
export function samplePosition(mile: number, total = 100.4): { lat: number; lon: number } {
  const lat0 = 34.6, lon0 = -112.4;
  const theta = (mile / total) * 2 * Math.PI;
  // ~16 mile radius loop, wobbly, so total length is close to 100 miles
  const r = 15.2 + 0.6 * Math.sin(theta * 7);
  const dLatMi = r * Math.sin(theta);
  const dLonMi = r * (1 - Math.cos(theta));
  return {
    lat: lat0 + dLatMi / 69.0,
    lon: lon0 + dLonMi / (69.0 * Math.cos((lat0 * Math.PI) / 180)),
  };
}

export function sampleGpx(stepMiles = 0.05): string {
  const total = SAMPLE_STATIONS[SAMPLE_STATIONS.length - 1].mile;
  const pts: string[] = [];
  for (let m = 0; m <= total + 1e-9; m += stepMiles) {
    const p = samplePosition(m, total);
    pts.push(`<trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"><ele>${(sampleElevationFt(m) * FT_TO_M).toFixed(1)}</ele></trkpt>`);
  }
  const wpts = SAMPLE_STATIONS.map((s) => {
    const p = samplePosition(s.mile, total);
    return `<wpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"><ele>${(sampleElevationFt(s.mile) * FT_TO_M).toFixed(1)}</ele><name>${s.name}</name></wpt>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Last Aid sample" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><name>Juniper Loop 100 (sample)</name></metadata>
${wpts.join('\n')}
<trk><name>Juniper Loop 100</name><trkseg>
${pts.join('\n')}
</trkseg></trk>
</gpx>`;
}

export function sampleStations(start: number): AidStation[] {
  return SAMPLE_STATIONS.map((s) => ({
    id: uid('st'),
    name: s.name,
    mile: s.mile,
    type: s.type,
    cutoff: s.cutoffH !== undefined ? start + s.cutoffH * 3_600_000 : undefined,
  }));
}

export function sampleRaceShell(start: number): Race {
  const r = newRace('Juniper Loop 100 (demo)', start);
  r.timezone = 'America/Phoenix';
  r.plan.goalFinishMin = 30 * 60;
  r.plan.fadePct = 0.3;
  return r;
}
