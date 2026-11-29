// Minimal, dependency-free GPX parser. Works in Node and the browser
// (no DOMParser), so it can be unit tested and run fully offline.

import type { TrackPoint, Waypoint } from './types';

const M_TO_FT = 3.28084;

export interface ParsedGpx {
  name?: string;
  points: TrackPoint[];
  waypoints: Waypoint[];
}

function attr(tag: string, name: string): string | undefined {
  const re = new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i');
  const m = tag.match(re);
  return m ? m[1] : undefined;
}

function child(body: string, name: string): string | undefined {
  const re = new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'i');
  const m = body.match(re);
  return m ? decodeEntities(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim()) : undefined;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, '&');
}

function parsePointElements(xml: string, tagName: string): { tag: string; body: string }[] {
  const out: { tag: string; body: string }[] = [];
  // self-closing or with body
  const re = new RegExp(`<(?:\\w+:)?${tagName}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${tagName}>)`, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    out.push({ tag: m[1] ?? '', body: m[2] ?? '' });
  }
  return out;
}

export function parseGpx(xml: string): ParsedGpx {
  if (!/<gpx\b/i.test(xml)) throw new Error('Not a GPX file');
  const toPoint = ({ tag, body }: { tag: string; body: string }): TrackPoint | null => {
    const lat = Number(attr(tag, 'lat'));
    const lon = Number(attr(tag, 'lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const ele = child(body, 'ele');
    const time = child(body, 'time');
    const p: TrackPoint = { lat, lon };
    if (ele !== undefined && ele !== '' && Number.isFinite(Number(ele))) p.eleFt = Number(ele) * M_TO_FT;
    if (time) {
      const t = Date.parse(time);
      if (Number.isFinite(t)) p.time = t;
    }
    return p;
  };

  let points = parsePointElements(xml, 'trkpt').map(toPoint).filter((p): p is TrackPoint => !!p);
  if (points.length === 0) {
    points = parsePointElements(xml, 'rtept').map(toPoint).filter((p): p is TrackPoint => !!p);
  }
  const waypoints: Waypoint[] = parsePointElements(xml, 'wpt')
    .map((el): Waypoint | null => {
      const p = toPoint(el);
      if (!p) return null;
      return { name: child(el.body, 'name') ?? 'Waypoint', lat: p.lat, lon: p.lon, eleFt: p.eleFt };
    })
    .filter((w): w is Waypoint => !!w);

  // name from <metadata><name> or first <trk><name>
  const meta = xml.match(/<metadata\b[^>]*>([\s\S]*?)<\/metadata>/i);
  const trk = xml.match(/<trk\b[^>]*>([\s\S]*?)<\/trk>/i);
  const name = (meta && child(meta[1], 'name')) || (trk && child(trk[1].split(/<trkseg/i)[0], 'name')) || undefined;

  if (points.length < 2) throw new Error('GPX has fewer than 2 track points');
  return { name, points, waypoints };
}
