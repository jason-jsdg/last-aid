import { useEffect, useRef, useState } from 'react';
import { confirmationText, parseIntake } from '../../engine/voice';
import type { Race } from '../../engine/types';
import { getPosition, micPermission, voiceErrorMessage, voiceSupport, type VoiceSupport, speak, startVoice, vibrate, type VoiceSession } from '../../state/device';
import { useStore } from '../../state/store';
import { MicStatus, useMic } from '../MicStatus';
import { resolveNote, TranscribeError, transcribeMessage } from '../../state/transcribe';

export function QuickLog({ race, onToast, bare }: { race: Race; onToast: (s: string) => void; bare?: boolean }) {
  const logIntake = useStore((s) => s.logIntake);
  const addNote = useStore((s) => s.addNote);
  const [listening, setListening] = useState(false);
  const [mic, askMic, setMic] = useMic();
  const [showSteps, setShowSteps] = useState(false);
  const micBlocked = mic === 'denied' || mic === 'unsupported';
  const [support, setSupport] = useState<VoiceSupport>();
  useEffect(() => {
    voiceSupport().then(setSupport);
  }, []);
  const session = useRef<VoiceSession | undefined>(undefined);
  const quick = race.foods.filter((f) => f.quickLog);

  const say = (t: string) => {
    onToast(t);
    speak(t);
  };

  const startListen = async () => {
    if (session.current) return;
    if (micBlocked) {
      setShowSteps(true);
      vibrate([30, 60, 30]);
      return;
    }
    if (mic === 'prompt') {
      // Ask first; a permission dialog in the middle of a hold doesn't work.
      const s = await askMic();
      if (s !== 'granted') setShowSteps(true);
      return;
    }
    vibrate([60]);
    setListening(true);
    session.current = await startVoice();
  };
  const stopListen = async () => {
    const s = session.current;
    session.current = undefined;
    setListening(false);
    if (!s) return;
    const r = await s.stop();
    // Only call it a microphone problem if the microphone permission really is off.
    if (r.error === 'not-allowed' && (await micPermission()) === 'denied') {
      setMic('denied');
      setShowSteps(true);
      say('The microphone is blocked. See how to allow it.');
      return;
    }
    const parsed = parseIntake(r.transcript, race.foods);
    const now = Date.now();
    if (parsed.items.length || parsed.waterMl) {
      logIntake(race.id, [
        ...parsed.items.map((i) => ({ time: now, foodItemId: i.foodId, quantity: i.quantity, source: 'voice' as const, status: 'done' as const })),
        ...(parsed.waterMl ? [{ time: now, waterMl: parsed.waterMl, quantity: 1, source: 'voice' as const, status: 'done' as const }] : []),
      ]);
    }
    if (!parsed.items.length && !parsed.waterMl) {
      if (!r.audioDataUrl) {
        addNote(race.id, { time: now, kind: 'voice_unparsed', text: r.transcript || undefined });
        say(r.transcript ? `Heard "${r.transcript}" but it didn't match your food list. Saved to fix after the race.` : voiceErrorMessage(r.error));
        return;
      }
      // The phone couldn't make sense of it: send the clip to Gemini (Endurance Logger's path).
      const noteId = addNote(race.id, { time: now, kind: 'voice_unparsed', audioDataUrl: r.audioDataUrl, pending: true });
      if (!navigator.onLine) {
        say(transcribeMessage('offline'));
        return;
      }
      onToast('Turning your voice note into text…');
      try {
        const res = await resolveNote(useStore.getState().races[race.id], noteId);
        if (res.parsed.items.length || res.parsed.waterMl) say(confirmationText(res.parsed, race.foods));
        else say(res.transcript ? `Heard "${res.transcript}" but it didn't match your food list. Saved to fix after the race.` : "Didn't hear any words. Hold the button, talk, then let go.");
      } catch (e) {
        say(transcribeMessage(e instanceof TranscribeError ? e.code : 'network'));
      }
      return;
    }
    if (parsed.unparsed.length) {
      addNote(race.id, { time: now, kind: 'voice_unparsed', text: parsed.unparsed.join(', '), audioDataUrl: r.audioDataUrl });
    }
    say(confirmationText(parsed, race.foods));
  };

  return (
    <section className={bare ? 'quicklog' : 'panel quicklog'}>
      {!bare && <h2>Quick log</h2>}
      <div className="qgrid">
        {quick.map((f) => (
          <button
            key={f.id}
            className="btn btn-lg"
            onClick={() => {
              logIntake(race.id, [{ time: Date.now(), foodItemId: f.id, quantity: 1, source: 'button', status: 'done' }]);
              vibrate([40]);
              say(`Logged ${f.name}${f.calories ? `, ${f.calories} calories` : ''}.`);
            }}
          >
            {f.name}
          </button>
        ))}
        <button
          className="btn btn-lg"
          onClick={() => {
            logIntake(race.id, [{ time: Date.now(), waterMl: 250, quantity: 1, source: 'button', status: 'done' }]);
            vibrate([40]);
            say('Logged 250 milliliters of water.');
          }}
        >
          + water
        </button>
        <button
          className="btn btn-lg btn-warn"
          onClick={async () => {
            const t = Date.now();
            say('Noted. Feeling bad.');
            const pos = await getPosition(8000);
            addNote(race.id, { time: t, kind: 'feeling_bad', lat: pos?.lat, lon: pos?.lon });
          }}
        >
          Feeling bad
        </button>
      </div>
      <button
        className={`btn btn-xl voice ${listening ? 'listening' : ''} ${micBlocked ? 'blocked' : ''}`}
        aria-describedby={micBlocked ? 'mic-blocked' : undefined}
        onPointerDown={(e) => {
          e.preventDefault();
          void startListen();
        }}
        onPointerUp={() => void stopListen()}
        onPointerLeave={() => listening && void stopListen()}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && !e.repeat && void startListen()}
        onKeyUp={(e) => (e.key === ' ' || e.key === 'Enter') && void stopListen()}
      >
        {micBlocked ? '🎙✕ Microphone blocked' : listening ? 'Listening… let go when done' : mic === 'prompt' ? '🎙 Tap to allow the microphone' : '🎙 Hold to say what you ate'}
      </button>
      <div id="mic-blocked">
        <MicStatus state={mic} ask={askMic} openSteps={showSteps} />
      </div>
      {mic === 'granted' && support && !support.recognizer && (
        <p className="muted small">
          {support.brave
            ? 'Brave can’t turn speech into text on the phone, so voice logs go to Gemini. With no signal they wait and get logged when you’re back in range.'
            : 'Voice logs go to Gemini for speech-to-text. With no signal they wait and get logged when you’re back in range.'}
        </p>
      )}
    </section>
  );
}
