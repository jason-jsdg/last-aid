// Voice clips -> text through the Worker's Gemini endpoint (Endurance
// Logger's approach). Clips recorded without signal wait as pending notes
// and are sent the next time the phone is online.

import { parseIntake, type ParsedIntake } from '../engine/voice';
import type { FoodItem, IntakeLog, Race } from '../engine/types';
import { useStore } from './store';

export class TranscribeError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

/** Food names and spoken aliases, sent as spelling hints. */
export function foodHints(foods: FoodItem[]): string[] {
  return [...new Set(foods.flatMap((f) => [f.name, ...f.aliases]).map((s) => s.trim()).filter(Boolean))];
}

export async function transcribeClip(audioDataUrl: string, hints: string[], timeoutMs = 20_000): Promise<string> {
  const m = audioDataUrl.match(/^data:([^;,]+)[^,]*;base64,(.*)$/);
  if (!m) throw new TranscribeError('bad-audio');
  if (!navigator.onLine) throw new TranscribeError('offline');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch('./api/transcribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ audio: m[2], mimeType: m[1], hints }),
      signal: ctl.signal,
    });
    const body = (await res.json().catch(() => ({}))) as { transcript?: string; error?: string };
    if (!res.ok) throw new TranscribeError(body.error ?? `http-${res.status}`);
    return body.transcript ?? '';
  } catch (e) {
    if (e instanceof TranscribeError) throw e;
    throw new TranscribeError(navigator.onLine ? 'network' : 'offline');
  } finally {
    clearTimeout(t);
  }
}

/** Intake entries for a parsed voice log, timed to when it was spoken. */
export function entriesFromParsed(parsed: ParsedIntake, time: number): Omit<IntakeLog, 'id'>[] {
  return [
    ...parsed.items.map((i) => ({ time, foodItemId: i.foodId, quantity: i.quantity, source: 'voice' as const, status: 'done' as const })),
    ...(parsed.waterMl ? [{ time, waterMl: parsed.waterMl, quantity: 1, source: 'voice' as const, status: 'done' as const }] : []),
  ];
}

export function transcribeMessage(code: string): string {
  switch (code) {
    case 'offline':
      return "No signal. Your voice note is saved and gets logged as soon as you're back in range.";
    case 'not-configured':
      return "Voice note saved. Speech-to-text isn't set up on the server yet.";
    case 'too-long':
      return 'That clip was too long to send. Keep voice logs short.';
    case 'rate-limited':
      return 'Speech-to-text is busy. Your voice note is saved and will be tried again.';
    default:
      return 'Couldn’t reach speech-to-text. Your voice note is saved and will be tried again.';
  }
}

const inFlight = new Set<string>();

/** Transcribe one note now. Returns what was heard and parsed, or throws a TranscribeError. */
export async function resolveNote(race: Race, noteId: string): Promise<{ transcript: string; parsed: ParsedIntake }> {
  const note = race.notes.find((n) => n.id === noteId);
  if (!note?.audioDataUrl) throw new TranscribeError('bad-audio');
  if (inFlight.has(noteId)) throw new TranscribeError('busy');
  inFlight.add(noteId);
  const { resolveVoiceNote } = useStore.getState();
  try {
    const transcript = await transcribeClip(note.audioDataUrl, foodHints(race.foods));
    const parsed = parseIntake(transcript, race.foods);
    const entries = entriesFromParsed(parsed, note.time);
    resolveVoiceNote(race.id, noteId, { transcript, entries, matched: entries.length > 0 });
    return { transcript, parsed };
  } catch (e) {
    const code = e instanceof TranscribeError ? e.code : 'network';
    // Keep waiting for signal or a server fix; give up only on clips that can't be sent.
    const keepPending = code !== 'too-long' && code !== 'bad-audio';
    if (code !== 'busy') resolveVoiceNote(race.id, noteId, { error: code, keepPending });
    throw e;
  } finally {
    inFlight.delete(noteId);
  }
}

/** Send every waiting voice note, across all races. Quietly stops when offline. */
export async function flushPending(): Promise<number> {
  if (!navigator.onLine) return 0;
  let done = 0;
  for (const race of Object.values(useStore.getState().races)) {
    for (const n of race.notes.filter((x) => x.pending && x.audioDataUrl)) {
      try {
        const fresh = useStore.getState().races[race.id];
        await resolveNote(fresh, n.id);
        done++;
      } catch (e) {
        const code = e instanceof TranscribeError ? e.code : '';
        if (code === 'offline' || code === 'not-configured') return done;
      }
    }
  }
  return done;
}
