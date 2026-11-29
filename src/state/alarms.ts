// Runs intake alarms while the app is open. Web apps cannot schedule
// notifications for when they are closed, so this ticks in the page and
// shows a system notification if the page is in the background.

import { useEffect, useMemo, useRef, useState } from 'react';
import { doseFor, enabledKinds, intervalFor, KIND_LABEL, nextDue, type Dose } from '../engine/alarms';
import { getPhase } from '../engine/race';
import type { AlarmKey, AlarmKind, IntakeLog, Race } from '../engine/types';
import { notify, speak, vibrate } from './device';
import { useStore } from './store';

export interface DueAlarm {
  key: AlarmKey;
  kinds: AlarmKind[];
  doses: Dose[];
  dueAt: number;
}

export function alarmKeys(race: Race): { key: AlarmKey; kinds: AlarmKind[] }[] {
  const kinds = enabledKinds(race);
  if (!kinds.length) return [];
  if (race.alarms.shared) return [{ key: 'all', kinds }];
  return kinds.map((k) => ({ key: k, kinds: [k] }));
}

export function computeAlarms(race: Race, now: number): { due: DueAlarm[]; upcoming: DueAlarm[] } {
  const ph = getPhase(race);
  if (ph.kind !== 'moving') return { due: [], upcoming: [] };
  const st = race.alarmState ?? { lastHandled: {}, snoozedUntil: {}, carry: {} };
  const list = alarmKeys(race).map(({ key, kinds }) => {
    const interval = key === 'all' ? race.alarms.sharedIntervalMin : intervalFor(race, kinds[0]);
    const dueAt = st.snoozedUntil[key] ?? nextDue(ph.departedAt, interval, st.lastHandled[key], now);
    const doses = kinds.map((k) => doseFor(race, k, race.alarms.carryMissed ? st.carry[k] ?? 0 : 0));
    return { key, kinds, doses, dueAt };
  });
  return {
    due: list.filter((a) => a.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt),
    upcoming: list.filter((a) => a.dueAt > now).sort((a, b) => a.dueAt - b.dueAt),
  };
}

export function vibrationFor(race: Race, kinds: AlarmKind[]): number[] {
  if (kinds.length > 1) return [300, 120, 300, 120, 300, 120, 900];
  return race.alarms.alarms.find((a) => a.kind === kinds[0])?.vibration ?? [400];
}

/** Intake entries for responding to an alarm. Skipped carbs/sodium items stay in the pack. */
export function entriesFor(alarm: DueAlarm, status: 'done' | 'skipped'): Omit<IntakeLog, 'id'>[] {
  const now = Date.now();
  return alarm.doses.map((d) => ({
    time: now,
    foodItemId: d.foodId,
    quantity: d.servings ?? 0,
    source: 'alarm' as const,
    status,
    alarmKind: d.kind,
    carbsG: d.kind === 'carbs' ? d.amount : undefined,
    fluidMl: d.kind === 'fluid' ? d.amount : undefined,
    sodiumMg: d.kind === 'sodium' ? d.amount : undefined,
  }));
}

export function respond(raceId: string, alarm: DueAlarm, action: 'done' | 'skipped' | 'snooze') {
  const s = useStore.getState();
  if (action === 'snooze') return s.handleAlarm(raceId, alarm.key, 'snooze');
  const missed: Partial<Record<AlarmKind, number>> = {};
  for (const d of alarm.doses) missed[d.kind] = action === 'skipped' ? d.amount : 0;
  s.handleAlarm(raceId, alarm.key, action, entriesFor(alarm, action), missed);
}

export function alarmTitle(a: DueAlarm): string {
  return a.kinds.length > 1 ? 'Eat and drink' : KIND_LABEL[a.kinds[0]];
}

/** Hook: ticking clock + alarm firing side effects. */
export function useAlarmRunner(race: Race | undefined): { now: number; due: DueAlarm[]; upcoming: DueAlarm[]; wakeDue: boolean } {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    const vis = () => setNow(Date.now());
    document.addEventListener('visibilitychange', vis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);

  const { due, upcoming } = useMemo(() => (race ? computeAlarms(race, now) : { due: [], upcoming: [] }), [race, now]);
  const wakeDue = !!race?.wakeAt && now >= race.wakeAt && getPhase(race).kind === 'sleeping';
  const fired = useRef(new Set<string>());

  useEffect(() => {
    if (!race) return;
    for (const a of due) {
      const id = `${race.id}:${a.key}:${a.dueAt}`;
      if (fired.current.has(id)) continue;
      fired.current.add(id);
      const text = a.doses.map((d) => d.text).join('. ');
      vibrate(vibrationFor(race, a.kinds));
      if (race.alarms.speak) speak(a.doses.map((d) => d.speech).join(' '), { interrupt: false });
      if (document.hidden) {
        void notify(alarmTitle(a), text, { tag: `alarm-${a.key}`, vibrate: vibrationFor(race, a.kinds), actions: true, data: { raceId: race.id, key: a.key } });
      }
    }
  }, [due, race]);

  useEffect(() => {
    if (!race || !wakeDue) return;
    const id = `${race.id}:wake:${race.wakeAt}`;
    if (fired.current.has(id)) return;
    fired.current.add(id);
    const pattern = [800, 300, 800, 300, 800, 300, 800];
    vibrate(pattern);
    speak('Time to wake up. Wake up.', { interrupt: true });
    void notify('Wake up', 'Your sleep alarm is going off.', { tag: 'wake', vibrate: pattern });
  }, [wakeDue, race]);

  // Keep buzzing every 20 s while an alarm is unanswered.
  useEffect(() => {
    if (!race || (!due.length && !wakeDue)) return;
    const t = setInterval(() => {
      vibrate(wakeDue ? [800, 300, 800] : vibrationFor(race, due[0]?.kinds ?? ['carbs']));
      if (wakeDue) speak('Wake up.', { interrupt: false });
    }, 20_000);
    return () => clearInterval(t);
  }, [due, wakeDue, race]);

  return { now, due, upcoming, wakeDue };
}

/** Handle Done/Skip/Snooze tapped on a system notification. */
export function listenForNotificationActions() {
  navigator.serviceWorker?.addEventListener('message', (e: MessageEvent) => {
    const d = e.data as { type?: string; action?: string; raceId?: string; key?: AlarmKey };
    if (d?.type !== 'alarm-action' || !d.raceId || !d.key) return;
    const race = useStore.getState().races[d.raceId];
    if (!race) return;
    const a = computeAlarms(race, Date.now()).due.find((x) => x.key === d.key);
    if (!a) return;
    const action = d.action === 'done' || d.action === 'skipped' || d.action === 'snooze' ? d.action : undefined;
    if (action) respond(d.raceId, a, action);
  });
}
