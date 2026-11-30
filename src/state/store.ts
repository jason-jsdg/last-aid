// App state, persisted on the device in IndexedDB. No network.

import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import { del, get, set } from 'idb-keyval';
import { migrateRace, newRace, uid } from '../engine/defaults';
import { buildCard, estimateCarrying, getPhase, packedFromCard, sortedStations } from '../engine/race';
import type { AlarmKey, AlarmKind, IntakeLog, Note, Race, StationLog } from '../engine/types';

const idbStorage: StateStorage = {
  getItem: async (name) => (await get<string>(name)) ?? null,
  setItem: async (name, value) => {
    await set(name, value);
  },
  removeItem: async (name) => {
    await del(name);
  },
};

interface UndoEntry {
  raceId: string;
  label: string;
  before: Race;
}

interface AppState {
  races: Record<string, Race>;
  undo: UndoEntry[];
  hydrated: boolean;
  createRace: (r?: Race) => string;
  deleteRace: (id: string) => void;
  duplicateRace: (id: string) => string;
  update: (id: string, fn: (r: Race) => Race) => void;
  /** like update, but pushes an undo entry */
  act: (id: string, label: string, fn: (r: Race) => Race) => void;
  undoLast: (id: string) => string | undefined;
  startRace: (id: string, at?: number) => void;
  arrive: (id: string, at?: number, source?: StationLog['source']) => void;
  leave: (id: string, at?: number) => void;
  passThrough: (id: string, at?: number) => void;
  /** end now (a long run cut short): logs arrival at the finish */
  finishNow: (id: string, at?: number) => void;
  /** keep going with a race that looked forgotten; alarms restart from now */
  resumeRace: (id: string, at?: number) => void;
  sleep: (id: string, wakeInMin?: number, at?: number) => void;
  wake: (id: string, at?: number) => void;
  logIntake: (id: string, entries: Omit<IntakeLog, 'id'>[]) => void;
  addNote: (id: string, note: Omit<Note, 'id'>) => string;
  /** a pending voice note was transcribed: log what matched, keep the words */
  resolveVoiceNote: (id: string, noteId: string, result: { transcript: string; entries: Omit<IntakeLog, 'id'>[]; matched: boolean } | { error: string; keepPending: boolean }) => void;
  handleAlarm: (id: string, key: AlarmKey, action: 'done' | 'skipped' | 'snooze', entries?: Omit<IntakeLog, 'id'>[], missed?: Partial<Record<AlarmKind, number>>) => void;
  resetRaceLog: (id: string) => void;
}

function upsertLog(r: Race, stationId: string, patch: (l: StationLog) => StationLog): Race {
  const existing = r.stationLogs.find((l) => l.stationId === stationId);
  const base: StationLog = existing ?? { stationId, source: 'tap' };
  const next = patch({ ...base });
  return {
    ...r,
    stationLogs: existing ? r.stationLogs.map((l) => (l.stationId === stationId ? next : l)) : [...r.stationLogs, next],
  };
}

function freshAlarms(r: Race): Race {
  return { ...r, alarmState: { lastHandled: {}, snoozedUntil: {}, carry: {} } };
}

export const useStore = create<AppState>()(
  persist(
    (setState, getState) => ({
      races: {},
      undo: [],
      hydrated: false,
      createRace: (r) => {
        const race = r ?? newRace();
        setState((s) => ({ races: { ...s.races, [race.id]: race } }));
        return race.id;
      },
      deleteRace: (id) =>
        setState((s) => {
          const races = { ...s.races };
          delete races[id];
          return { races, undo: s.undo.filter((u) => u.raceId !== id) };
        }),
      duplicateRace: (id) => {
        const src = getState().races[id];
        const copy: Race = {
          ...structuredClone(src),
          id: uid('race'),
          name: `${src.name} (copy)`,
          createdAt: Date.now(),
          stationLogs: [],
          intake: [],
          notes: [],
          packOverride: undefined,
          alarmState: undefined,
          cardChecks: undefined,
          wakeAt: undefined,
        };
        setState((s) => ({ races: { ...s.races, [copy.id]: copy } }));
        return copy.id;
      },
      update: (id, fn) =>
        setState((s) => (s.races[id] ? { races: { ...s.races, [id]: fn(s.races[id]) } } : s)),
      act: (id, label, fn) =>
        setState((s) => {
          const before = s.races[id];
          if (!before) return s;
          return {
            races: { ...s.races, [id]: fn(before) },
            undo: [...s.undo.slice(-19), { raceId: id, label, before }],
          };
        }),
      undoLast: (id) => {
        const s = getState();
        const idx = s.undo.map((u) => u.raceId).lastIndexOf(id);
        if (idx < 0) return undefined;
        const entry = s.undo[idx];
        setState({ races: { ...s.races, [id]: entry.before }, undo: s.undo.filter((_, i) => i !== idx) });
        return entry.label;
      },
      startRace: (id, at = Date.now()) =>
        getState().act(id, 'Start', (r) => {
          const st = sortedStations(r);
          if (!st.length) return r;
          const card = buildCard(r, 0, at);
          const carrying = { items: {}, waterMl: 0 };
          let next = upsertLog(r, st[0].id, (l) => ({
            ...l,
            arrivedAt: l.arrivedAt ?? at,
            departedAt: at,
            source: 'tap',
            packed: card ? packedFromCard(card, carrying) : undefined,
            predicted: card ? { fastMin: card.prediction.fastMin, likelyMin: card.prediction.likelyMin, slowMin: card.prediction.slowMin } : undefined,
            rates: card
              ? { carbsGPerH: card.supplies.rates.carbsGPerH, fluidMlPerH: card.supplies.rates.fluidMlPerH, sodiumMgPerH: card.supplies.rates.sodiumMgPerH, summary: card.adjusted?.summary }
              : undefined,
          }));
          next = { ...next, cardChecks: undefined, packOverride: undefined };
          return freshAlarms(next);
        }),
      arrive: (id, at = Date.now(), source = 'tap') =>
        getState().act(id, 'I’m here', (r) => {
          const ph = getPhase(r);
          if (ph.kind !== 'moving') return r;
          const st = sortedStations(r);
          const next = st[ph.fromIndex + 1];
          if (!next) return r;
          return { ...upsertLog(r, next.id, (l) => ({ ...l, arrivedAt: at, departedAt: undefined, source })), cardChecks: undefined };
        }),
      leave: (id, at = Date.now()) =>
        getState().act(id, 'Leaving', (r) => {
          const ph = getPhase(r);
          if (ph.kind !== 'at_station' && ph.kind !== 'sleeping') return r;
          const st = sortedStations(r);
          const here = st[ph.index];
          const card = buildCard(r, ph.index, at, ph.arrivedAt);
          const carrying = estimateCarrying(r, ph.index);
          const next = upsertLog(r, here.id, (l) => ({
            ...l,
            departedAt: at,
            sleeps: l.sleeps?.map((s) => (s.end === undefined ? { ...s, end: at } : s)),
            packed: card ? packedFromCard(card, carrying) : undefined,
            predicted: card ? { fastMin: card.prediction.fastMin, likelyMin: card.prediction.likelyMin, slowMin: card.prediction.slowMin } : undefined,
            rates: card
              ? { carbsGPerH: card.supplies.rates.carbsGPerH, fluidMlPerH: card.supplies.rates.fluidMlPerH, sodiumMgPerH: card.supplies.rates.sodiumMgPerH, summary: card.adjusted?.summary }
              : undefined,
          }));
          return freshAlarms({ ...next, packOverride: undefined, cardChecks: undefined, wakeAt: undefined });
        }),
      passThrough: (id, at = Date.now()) => {
        const s = getState();
        s.arrive(id, at);
        s.leave(id, at);
      },
      resumeRace: (id, at = Date.now()) =>
        getState().update(id, (r) => {
          const keys = ['carbs', 'fluid', 'sodium', 'all'] as const;
          const lastHandled = Object.fromEntries(keys.map((k) => [k, at]));
          return { ...r, resumedAt: at, alarmState: { lastHandled, snoozedUntil: {}, carry: {} } };
        }),
      finishNow: (id, at = Date.now()) =>
        getState().act(id, 'End run', (r) => {
          const st = sortedStations(r);
          const fin = st[st.length - 1];
          if (!fin) return r;
          const withLeave = r.stationLogs.map((l) => (l.arrivedAt !== undefined && l.departedAt === undefined && l.stationId !== fin.id ? { ...l, departedAt: at } : l));
          return { ...upsertLog({ ...r, stationLogs: withLeave }, fin.id, (l) => ({ ...l, arrivedAt: at, source: 'tap' })), wakeAt: undefined };
        }),
      sleep: (id, wakeInMin, at = Date.now()) =>
        getState().act(id, 'Sleeping', (r) => {
          const ph = getPhase(r);
          if (ph.kind !== 'at_station') return r;
          const here = sortedStations(r)[ph.index];
          const next = upsertLog(r, here.id, (l) => ({ ...l, sleeps: [...(l.sleeps ?? []), { start: at }] }));
          return { ...next, wakeAt: wakeInMin ? at + wakeInMin * 60_000 : undefined };
        }),
      wake: (id, at = Date.now()) =>
        getState().act(id, 'Awake', (r) => {
          const ph = getPhase(r);
          if (ph.kind !== 'sleeping') return r;
          const here = sortedStations(r)[ph.index];
          const next = upsertLog(r, here.id, (l) => ({
            ...l,
            sleeps: l.sleeps?.map((s) => (s.end === undefined ? { ...s, end: at } : s)),
          }));
          return { ...next, wakeAt: undefined };
        }),
      logIntake: (id, entries) =>
        getState().act(id, 'Log', (r) => ({ ...r, intake: [...r.intake, ...entries.map((e) => ({ ...e, id: uid('in') }))] })),
      addNote: (id, note) => {
        const noteId = uid('note');
        getState().update(id, (r) => ({ ...r, notes: [...r.notes, { ...note, id: noteId }] }));
        return noteId;
      },
      resolveVoiceNote: (id, noteId, result) =>
        getState().update(id, (r) => {
          const note = r.notes.find((n) => n.id === noteId);
          if (!note) return r;
          if ('error' in result) {
            return { ...r, notes: r.notes.map((n) => (n.id === noteId ? { ...n, pending: result.keepPending, error: result.error } : n)) };
          }
          const notes = result.matched
            ? // Logged: keep the words, drop the audio to save space on the phone.
              r.notes.map((n) => (n.id === noteId ? { ...n, kind: 'text' as const, text: `Voice: ${result.transcript}`, audioDataUrl: undefined, pending: false, error: undefined } : n))
            : r.notes.map((n) => (n.id === noteId ? { ...n, text: result.transcript || undefined, pending: false, error: result.transcript ? undefined : 'No words heard' } : n));
          return { ...r, notes, intake: [...r.intake, ...result.entries.map((e) => ({ ...e, id: uid('in') }))] };
        }),
      handleAlarm: (id, key, action, entries = [], missed = {}) =>
        getState().update(id, (r) => {
          const now = Date.now();
          const st = r.alarmState ?? { lastHandled: {}, snoozedUntil: {}, carry: {} };
          if (action === 'snooze') {
            return { ...r, alarmState: { ...st, snoozedUntil: { ...st.snoozedUntil, [key]: now + r.alarms.snoozeMin * 60_000 } } };
          }
          const carry = { ...st.carry };
          const kinds = Object.keys(missed) as AlarmKind[];
          if (action === 'done') for (const k of kinds) carry[k] = 0;
          if (action === 'skipped' && r.alarms.carryMissed) for (const k of kinds) carry[k] = missed[k];
          const snoozedUntil = { ...st.snoozedUntil };
          delete snoozedUntil[key];
          return {
            ...r,
            intake: [...r.intake, ...entries.map((e) => ({ ...e, id: uid('in') }))],
            alarmState: { lastHandled: { ...st.lastHandled, [key]: now }, snoozedUntil, carry },
          };
        }),
      resetRaceLog: (id) =>
        getState().act(id, 'Reset race log', (r) => ({
          ...r,
          stationLogs: [],
          intake: [],
          notes: [],
          packOverride: undefined,
          alarmState: undefined,
          cardChecks: undefined,
          wakeAt: undefined,
        })),
    }),
    {
      name: 'last-aid',
      version: 1,
      storage: createJSONStorage(() => idbStorage),
      partialize: (s) => ({ races: s.races }) as unknown as AppState,
      onRehydrateStorage: () => (state) => {
        if (state) {
          const races: Record<string, Race> = {};
          for (const [k, v] of Object.entries(state.races ?? {})) races[k] = migrateRace(v);
          useStore.setState({ races, hydrated: true });
        } else {
          useStore.setState({ hydrated: true });
        }
      },
    },
  ),
);

export function useRace(id: string | undefined): Race | undefined {
  return useStore((s) => (id ? s.races[id] : undefined));
}
