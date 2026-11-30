// Downloads forecasts by itself when a race is within Open-Meteo's ~16-day
// range and the phone is online, so the runner never has to remember to.
import { goalPlan, getPhase, sortedStations } from '../engine/race';
import type { Race } from '../engine/types';
import { fetchForecast } from './device';
import { useStore } from './store';

const DAY = 86_400_000;
const REFRESH_MS = 6 * 3_600_000;
const tried = new Map<string, number>();

export function needsForecast(r: Race, now = Date.now()): boolean {
  if (getPhase(r).kind === 'finished') return false;
  if (r.start > now + 15 * DAY) return false;
  const end = Math.max(r.start + 36 * 3_600_000, ...goalPlan(r).stations.map((s) => s.plannedDeparture));
  if (end < now - DAY) return false;
  if (!sortedStations(r).some((s) => s.lat !== undefined && s.lon !== undefined)) return false;
  const fetched = r.forecasts[0]?.fetchedAt ?? 0;
  return now - fetched > REFRESH_MS && now - (tried.get(r.id) ?? 0) > REFRESH_MS / 2;
}

export async function refreshForecasts(): Promise<void> {
  if (!navigator.onLine) return;
  const now = Date.now();
  for (const r of Object.values(useStore.getState().races)) {
    if (!needsForecast(r, now)) continue;
    tried.set(r.id, now);
    const st = sortedStations(r).filter((s) => s.lat !== undefined && s.lon !== undefined);
    const end = Math.max(r.start + 36 * 3_600_000, ...goalPlan(r).stations.map((s) => s.plannedDeparture)) + DAY;
    try {
      const res = await fetchForecast(st.map((s) => ({ lat: s.lat!, lon: s.lon! })), Math.max(now - DAY, r.start - DAY), Math.min(end, now + 15 * DAY));
      useStore.getState().update(r.id, (x) => ({ ...x, forecasts: st.map((s, i) => ({ stationId: s.id, fetchedAt: now, hours: res[i] ?? [] })) }));
    } catch {
      /* try again later */
    }
  }
}
