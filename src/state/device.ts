// Thin wrappers over browser device APIs. Everything here works offline
// except fetchForecast, which is only used during setup.

import type { HourlyForecast } from '../engine/types';

// ---------- Text to speech ----------
let cachedVoice: SpeechSynthesisVoice | null | undefined;
function pickVoice(): SpeechSynthesisVoice | null {
  if (cachedVoice !== undefined && cachedVoice !== null) return cachedVoice;
  const voices = window.speechSynthesis?.getVoices?.() ?? [];
  const en = voices.filter((v) => v.lang?.toLowerCase().startsWith('en'));
  // Local voices work in airplane mode; network voices do not.
  cachedVoice = en.find((v) => v.localService && v.default) ?? en.find((v) => v.localService) ?? en[0] ?? null;
  return cachedVoice;
}

export function canSpeak(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function speak(text: string, opts: { rate?: number; interrupt?: boolean } = {}): void {
  if (!canSpeak() || !text) return;
  const synth = window.speechSynthesis;
  if (opts.interrupt !== false) synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const v = pickVoice();
  if (v) u.voice = v;
  u.rate = opts.rate ?? 0.95;
  synth.speak(u);
}

export function stopSpeaking(): void {
  if (canSpeak()) window.speechSynthesis.cancel();
}

export function localVoiceAvailable(): boolean {
  if (!canSpeak()) return false;
  return window.speechSynthesis.getVoices().some((v) => v.localService);
}

// ---------- Vibration + notifications ----------
export function vibrate(pattern: number[]): boolean {
  try {
    return navigator.vibrate?.(pattern) ?? false;
  } catch {
    return false;
  }
}

export async function requestNotifications(): Promise<NotificationPermission | 'unsupported'> {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'default') return Notification.requestPermission();
  return Notification.permission;
}

export async function notify(title: string, body: string, opts: { tag?: string; vibrate?: number[]; actions?: boolean; data?: unknown } = {}): Promise<boolean> {
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  const options: NotificationOptions & { vibrate?: number[]; actions?: { action: string; title: string }[]; renotify?: boolean; requireInteraction?: boolean } = {
    body,
    tag: opts.tag,
    icon: './icon.svg',
    badge: './icon.svg',
    vibrate: opts.vibrate,
    renotify: true,
    requireInteraction: true,
    data: opts.data,
  };
  if (opts.actions) {
    options.actions = [
      { action: 'done', title: 'Done' },
      { action: 'skipped', title: 'Skip' },
      { action: 'snooze', title: 'Snooze' },
    ];
  }
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      await reg.showNotification(title, options);
      return true;
    }
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

// ---------- Screen wake lock ----------
let wakeLock: { release: () => Promise<void> } | null = null;
export async function setWakeLock(on: boolean): Promise<boolean> {
  try {
    if (on) {
      const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      if (!wl) return false;
      wakeLock = await wl.request('screen');
      return true;
    }
    await wakeLock?.release();
    wakeLock = null;
    return true;
  } catch {
    return false;
  }
}

// ---------- Location (only on request) ----------
export function getPosition(timeoutMs = 10_000): Promise<{ lat: number; lon: number } | undefined> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(undefined);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => resolve(undefined),
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 5 * 60_000 },
    );
  });
}

// ---------- Speech recognition (voice logging) ----------
type SR = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  processLocally?: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export function speechRecognitionCtor(): (new () => SR) | undefined {
  const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export interface VoiceSession {
  stop: () => Promise<{ transcript: string; audioDataUrl?: string; error?: string }>;
}

/** Brave ships the speech recognition API but blocks the service behind it, so every attempt fails. */
export async function isBrave(): Promise<boolean> {
  try {
    const b = (navigator as Navigator & { brave?: { isBrave?: () => Promise<boolean> } }).brave;
    return !!(b?.isBrave && (await b.isBrave()));
  } catch {
    return false;
  }
}

/** Whether on-device recognition is ready for English (newer Chrome-based browsers only). */
async function localSpeechAvailable(Ctor: unknown): Promise<boolean> {
  try {
    const avail = (Ctor as { available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string> }).available;
    if (!avail) return false;
    return (await avail({ langs: ['en-US'], processLocally: true })) === 'available';
  } catch {
    return false;
  }
}

export interface VoiceSupport {
  recognizer: boolean;
  brave: boolean;
  onDevice: boolean;
}

export async function voiceSupport(): Promise<VoiceSupport> {
  const Ctor = speechRecognitionCtor();
  const brave = await isBrave();
  return { recognizer: !!Ctor && !brave, brave, onDevice: !!Ctor && !brave && (await localSpeechAvailable(Ctor)) };
}

/** Plain-language reason a voice log produced no words. */
export function voiceErrorMessage(error: string | undefined): string {
  switch (error) {
    case 'brave':
      return "Brave can't turn speech into text. Your voice note is saved to fix after the run. Use the food buttons, or open Last Aid in Chrome for voice logging.";
    case 'not-supported':
      return "This browser can't turn speech into text. Your voice note is saved to fix after the run.";
    case 'no-speech':
      return "Didn't hear any words. Hold the button, talk, then let go.";
    case 'audio-capture':
      return "Couldn't use the microphone. Another app may be using it. Your clip is saved if there was one.";
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Speech recognition is blocked in this browser. Your voice note is saved.';
    case 'network':
      return 'Speech-to-text needs a connection on this phone and there is none. Your voice note is saved to fix later.';
    case 'language-not-supported':
      return "This phone has no offline English speech pack. Your voice note is saved. Install one in your phone's speech settings.";
    case 'aborted':
      return 'Voice log was cut off. Your clip is saved.';
    default:
      return error ? `Speech-to-text failed (${error}). Your voice note is saved.` : "Didn't catch that. Saved the audio to fix after the race.";
  }
}

/** Start listening (and recording audio as a backup). Call stop() when the button is released. */
export async function startVoice(): Promise<VoiceSession> {
  const brave = await isBrave();
  const Ctor = brave ? undefined : speechRecognitionCtor();
  const local = Ctor ? await localSpeechAvailable(Ctor) : false;
  let transcript = '';
  let error: string | undefined;
  let ended = false;
  let rec: SR | undefined;
  let endResolve: (() => void) | undefined;
  const endPromise = new Promise<void>((r) => (endResolve = r));
  if (Ctor) {
    rec = new Ctor();
    rec.lang = 'en-US';
    // Interim results too, so words already heard survive letting go early.
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.continuous = true;
    // On-device only when the phone actually has the speech pack. Forcing it
    // otherwise makes every attempt fail.
    if (local) {
      try {
        rec.processLocally = true;
      } catch {
        /* ignore */
      }
    }
    rec.onresult = (e) => {
      const t = Array.from(e.results)
        .map((r) => r[0]?.transcript ?? '')
        .join(' ')
        .trim();
      if (t) transcript = t;
    };
    rec.onerror = (e) => {
      error = e.error;
    };
    rec.onend = () => {
      ended = true;
      endResolve?.();
    };
    try {
      rec.start();
    } catch (e) {
      error = String(e);
      ended = true;
      endResolve?.();
    }
  } else {
    error = brave ? 'brave' : 'not-supported';
    ended = true;
    endResolve?.();
  }

  // Audio backup so nothing is lost if recognition fails.
  let recorder: MediaRecorder | undefined;
  const chunks: Blob[] = [];
  let stream: MediaStream | undefined;
  try {
    stream = await navigator.mediaDevices?.getUserMedia({ audio: true });
    if (stream && 'MediaRecorder' in window) {
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.start();
    }
  } catch {
    /* microphone not available */
  }

  return {
    stop: async () => {
      try {
        rec?.stop();
      } catch {
        /* ignore */
      }
      const recDone = recorder
        ? new Promise<void>((r) => {
            recorder!.onstop = () => r();
            recorder!.stop();
          })
        : Promise.resolve();
      await Promise.race([Promise.all([endPromise, recDone]), new Promise((r) => setTimeout(r, 3000))]);
      stream?.getTracks().forEach((t) => t.stop());
      let audioDataUrl: string | undefined;
      if (chunks.length) {
        const blob = new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' });
        audioDataUrl = await new Promise<string>((res) => {
          const fr = new FileReader();
          fr.onload = () => res(String(fr.result));
          fr.readAsDataURL(blob);
        });
      }
      void ended;
      return { transcript, audioDataUrl, error };
    },
  };
}

// ---------- Files ----------
export function download(filename: string, content: string, type = 'application/json'): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readFileText(file: File): Promise<string> {
  return file.text();
}

// ---------- Weather (setup only, needs internet) ----------
/**
 * Hourly forecast from Open-Meteo (free, no key). Only called from setup
 * when the runner taps "Download forecast". Sends the station coordinates.
 */
export async function fetchForecast(points: { lat: number; lon: number }[], from: number, to: number): Promise<HourlyForecast[][]> {
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const lat = points.map((p) => p.lat.toFixed(4)).join(',');
  const lon = points.map((p) => p.lon.toFixed(4)).join(',');
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&hourly=temperature_2m,precipitation_probability&temperature_unit=fahrenheit&timezone=UTC` +
    `&start_date=${day(from)}&end_date=${day(to)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Forecast request failed (${res.status}). ${(await res.text()).slice(0, 200)}`);
  const json = await res.json();
  const list = Array.isArray(json) ? json : [json];
  return list.map((j: { hourly: { time: string[]; temperature_2m: number[]; precipitation_probability: (number | null)[] } }) =>
    j.hourly.time.map((t, i) => ({
      time: Date.parse(t + 'Z'),
      tempF: j.hourly.temperature_2m[i],
      precipProb: j.hourly.precipitation_probability[i] ?? 0,
    })),
  );
}

export function isStandalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export async function offlineReady(): Promise<boolean> {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg?.active) return false;
    const keys = await caches.keys();
    return keys.some((k) => k.includes('precache'));
  } catch {
    return false;
  }
}

// ---------- Microphone permission ----------
export type MicState = 'granted' | 'prompt' | 'denied' | 'unsupported' | 'unknown';

/** Current microphone permission, without prompting. */
export async function micPermission(): Promise<MicState> {
  if (!navigator.mediaDevices?.getUserMedia) return 'unsupported';
  try {
    const p = await navigator.permissions?.query({ name: 'microphone' as PermissionName });
    return p ? (p.state as MicState) : 'unknown';
  } catch {
    return 'unknown'; // some browsers can't query the microphone
  }
}

/** Watch the permission so the UI updates when the runner comes back from settings. */
export function watchMicPermission(cb: (s: MicState) => void): () => void {
  let status: PermissionStatus | undefined;
  let stop = false;
  const onChange = () => status && cb(status.state as MicState);
  const recheck = () => document.visibilityState === 'visible' && micPermission().then((s) => !stop && cb(s));
  navigator.permissions
    ?.query({ name: 'microphone' as PermissionName })
    .then((s) => {
      if (stop) return;
      status = s;
      s.addEventListener('change', onChange);
    })
    .catch(() => undefined);
  document.addEventListener('visibilitychange', recheck);
  return () => {
    stop = true;
    status?.removeEventListener('change', onChange);
    document.removeEventListener('visibilitychange', recheck);
  };
}

/** Ask for the microphone (shows the browser prompt when it can). */
export async function requestMic(): Promise<MicState> {
  if (!navigator.mediaDevices?.getUserMedia) return 'unsupported';
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach((t) => t.stop());
    return 'granted';
  } catch (e) {
    const name = (e as { name?: string })?.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
    if (name === 'NotFoundError') return 'unsupported';
    return 'denied';
  }
}
