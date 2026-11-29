// Darkness windows computed locally with suncalc, so no network is needed.

import SunCalc from 'suncalc';

export type DarkMode = 'sunset' | 'civil';
export type Interval = [number, number];

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface SunDay {
  date: number;
  sunrise?: number;
  sunset?: number;
  dawn?: number;
  dusk?: number;
}

function valid(d: Date | undefined): number | undefined {
  if (!d) return undefined;
  const t = d.getTime();
  return Number.isFinite(t) ? t : undefined;
}

/** Sun times for each day touching [from, to]. */
export function sunDays(lat: number, lon: number, from: number, to: number): SunDay[] {
  const out: SunDay[] = [];
  // Sample at local solar noon-ish to avoid date boundary problems.
  const solarOffset = (lon / 360) * DAY;
  const firstNoon = Math.floor((from + solarOffset) / DAY) * DAY + DAY / 2 - solarOffset - DAY;
  for (let t = firstNoon; t <= to + DAY; t += DAY) {
    const times = SunCalc.getTimes(new Date(t), lat, lon);
    out.push({
      date: t,
      sunrise: valid(times.sunrise),
      sunset: valid(times.sunset),
      dawn: valid(times.dawn),
      dusk: valid(times.dusk),
    });
  }
  return out;
}

/** Dark intervals (sunset to sunrise, or civil dusk to civil dawn) covering [from, to]. */
export function darkIntervals(lat: number, lon: number, from: number, to: number, mode: DarkMode = 'sunset'): Interval[] {
  const days = sunDays(lat, lon, from - DAY, to + DAY);
  const starts = days
    .map((d) => (mode === 'civil' ? d.dusk : d.sunset))
    .filter((x): x is number => x !== undefined)
    .sort((a, b) => a - b);
  const ends = days
    .map((d) => (mode === 'civil' ? d.dawn : d.sunrise))
    .filter((x): x is number => x !== undefined)
    .sort((a, b) => a - b);
  const intervals: Interval[] = [];
  for (const s of starts) {
    const e = ends.find((x) => x > s);
    if (e === undefined) continue;
    if (e < from || s > to) continue;
    if (intervals.length && Math.abs(intervals[intervals.length - 1][0] - s) < HOUR) continue;
    intervals.push([s, e]);
  }
  // Polar edge case: if no events at all, decide by sun altitude at midpoint.
  if (starts.length === 0 && ends.length === 0) {
    const mid = (from + to) / 2;
    const alt = SunCalc.getPosition(new Date(mid), lat, lon).altitude;
    if (alt < 0) intervals.push([from, to]);
  }
  return intervals;
}

export interface DarkOverlap {
  /** total darkness inside the window, ms */
  darkMs: number;
  /** first moment of darkness inside the window */
  firstDark?: number;
  /** last moment of darkness inside the window */
  lastDark?: number;
  /** whether the window starts in darkness */
  startsDark: boolean;
  /** whether the window ends in darkness */
  endsDark: boolean;
  /** when the window starts dark: when that darkness ends */
  darkEndsAt?: number;
  /** when darkness begins (if the window starts light) */
  darkStartsAt?: number;
}

export function overlap(window: Interval, intervals: Interval[]): DarkOverlap {
  const [ws, we] = window;
  let darkMs = 0;
  let firstDark: number | undefined;
  let lastDark: number | undefined;
  let startsDark = false;
  let endsDark = false;
  let darkEndsAt: number | undefined;
  let darkStartsAt: number | undefined;
  for (const [s, e] of intervals) {
    const a = Math.max(s, ws);
    const b = Math.min(e, we);
    if (b > a) {
      darkMs += b - a;
      if (firstDark === undefined) firstDark = a;
      lastDark = b;
    }
    if (s <= ws && e > ws) {
      startsDark = true;
      darkEndsAt = e;
    }
    if (s < we && e >= we) endsDark = true;
    if (s > ws && s < we && darkStartsAt === undefined) darkStartsAt = s;
  }
  return { darkMs, firstDark, lastDark, startsDark, endsDark, darkEndsAt, darkStartsAt };
}

export function darkFraction(window: Interval, intervals: Interval[]): number {
  const len = window[1] - window[0];
  if (len <= 0) return 0;
  return overlap(window, intervals).darkMs / len;
}
