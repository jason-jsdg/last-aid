// Gear logic (spec 4.4): darkness, temperature and rain.

import { overlap, type Interval } from './sun';
import type { GearSettings, HourlyForecast } from './types';

const MIN = 60_000;
const HOUR = 60 * MIN;

export interface GearLine {
  item: string;
  reason: string;
  /** less certain call (e.g. no forecast) */
  uncertain?: boolean;
}

export interface TempEstimate {
  /** coldest expected temperature at the high point, °F */
  lowF?: number;
  /** warmest forecast temperature at the station, °F */
  highF?: number;
  maxPrecipProb?: number;
  hasForecast: boolean;
}

/** temp_at_high_point = temp_at_station - lapse * (high_point_ft - station_ft) / 1000 */
export function tempAtHighPoint(tempAtStationF: number, stationFt: number, highPointFt: number, lapsePer1000 = 3.5): number {
  return tempAtStationF - (lapsePer1000 * Math.max(0, highPointFt - stationFt)) / 1000;
}

/** Forecast hours that touch the window (including the hour the window starts in). */
export function forecastInWindow(hours: HourlyForecast[], window: Interval): HourlyForecast[] {
  return hours.filter((h) => h.time + HOUR > window[0] && h.time <= window[1]);
}

export function estimateTemps(args: {
  forecast?: HourlyForecast[];
  window: Interval;
  stationFt?: number;
  highPointFt?: number;
  lapsePer1000: number;
}): TempEstimate {
  const hrs = args.forecast ? forecastInWindow(args.forecast, args.window) : [];
  if (!hrs.length) return { hasForecast: false };
  const minAtStation = Math.min(...hrs.map((h) => h.tempF));
  const highF = Math.max(...hrs.map((h) => h.tempF));
  const lowF =
    args.stationFt !== undefined && args.highPointFt !== undefined
      ? tempAtHighPoint(minAtStation, args.stationFt, args.highPointFt, args.lapsePer1000)
      : minAtStation;
  return { lowF, highF, maxPrecipProb: Math.max(...hrs.map((h) => h.precipProb)), hasForecast: true };
}

export interface GearInput {
  window: Interval;
  darkness: Interval[];
  temps: TempEstimate;
  settings: GearSettings;
  formatTime: (t: number) => string;
}

export function gearFor(input: GearInput & { crossesMidnight: boolean }): GearLine[] {
  const { window, darkness, temps, settings: s, formatTime } = input;
  const lines: GearLine[] = [];
  const o = overlap(window, darkness);
  const totalH = (window[1] - window[0]) / HOUR;
  const darkH = o.darkMs / HOUR;
  const isDark = o.darkMs > 0;

  if (isDark) {
    const short =
      o.startsDark && o.darkEndsAt !== undefined && o.darkEndsAt - window[0] <= s.headlampShortMin * MIN && !o.darkStartsAt;
    const needSpare = darkH >= s.spareBatteryDarkHours || (s.spareBatteryAfterMidnight && input.crossesMidnight);
    if (short && !needSpare) {
      const mins = Math.max(5, Math.round((o.darkEndsAt! - window[0]) / MIN / 5) * 5);
      lines.push({
        item: 'Headlamp',
        reason: `only for the first ${mins} min. Can stash it after sunrise at ${formatTime(o.darkEndsAt!)}.`,
      });
    } else {
      const allDark = o.startsDark && o.endsDark;
      const when = o.startsDark ? 'dark when you leave' : `dark from ${formatTime(o.firstDark!)}`;
      const share = allDark ? `dark the whole way, about ${fmtHours(darkH)}` : `${when}, about ${fmtHours(darkH)} of your ${fmtHours(totalH)}`;
      lines.push({
        item: needSpare ? 'Headlamp + spare battery' : 'Headlamp',
        reason: o.startsDark && !allDark ? `${share}, light from ${formatTime(o.darkEndsAt!)}` : share,
      });
    }
  }

  if (temps.hasForecast && temps.lowF !== undefined) {
    const low = Math.round(temps.lowF);
    if (temps.lowF < s.jacketBelowF) lines.push({ item: 'Jacket', reason: `about ${low}°F at the high point` });
    if (temps.lowF < s.glovesHatBelowF) lines.push({ item: 'Gloves + hat', reason: `below ${s.glovesHatBelowF}°F` });
    if ((temps.maxPrecipProb ?? 0) >= s.rainProbPct)
      lines.push({ item: 'Rain shell', reason: `${Math.round(temps.maxPrecipProb!)}% chance of rain` });
  } else if (isDark && darkH >= 1) {
    lines.push({ item: 'Jacket', reason: 'night section, no forecast. Less certain.', uncertain: true });
    if (darkH >= 3) lines.push({ item: 'Gloves', reason: 'long night section, no forecast. Less certain.', uncertain: true });
  }

  if (s.sunProtection && o.startsDark && !o.endsDark && window[1] - (o.darkEndsAt ?? window[1]) > HOUR) {
    lines.push({ item: 'Sunglasses + sun protection', reason: `sun is up from ${formatTime(o.darkEndsAt!)}` });
  }

  for (const r of s.custom) {
    if (!r.enabled || !r.item.trim()) continue;
    if (lines.some((l) => l.item.toLowerCase() === r.item.trim().toLowerCase())) continue;
    let hit: string | null = null;
    switch (r.condition) {
      case 'always':
        hit = 'always';
        break;
      case 'dark':
        if (isDark) hit = 'darkness in this section';
        break;
      case 'dark_duration_over':
        if (darkH > (r.threshold ?? 0)) hit = `more than ${r.threshold}h of darkness`;
        break;
      case 'temp_below':
        if (temps.lowF !== undefined && temps.lowF < (r.threshold ?? 0)) hit = `below ${r.threshold}°F`;
        break;
      case 'rain':
        if ((temps.maxPrecipProb ?? 0) >= (r.threshold ?? s.rainProbPct)) hit = 'rain in the forecast';
        break;
      case 'ends_in_sun_after_night':
        if (o.startsDark && !o.endsDark) hit = 'sun comes up during this section';
        break;
    }
    if (hit) lines.push({ item: r.item.trim(), reason: hit });
  }
  return lines;
}

function fmtHours(h: number): string {
  if (h < 1) return `${Math.max(5, Math.round((h * 60) / 5) * 5)} min`;
  const r = Math.round(h * 2) / 2;
  return `${r % 1 === 0 ? r.toFixed(0) : r.toFixed(1)} hours`.replace(/^1 hours/, '1 hour');
}
