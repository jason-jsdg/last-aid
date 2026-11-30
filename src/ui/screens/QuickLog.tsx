import { useRef, useState } from 'react';
import { confirmationText, parseIntake } from '../../engine/voice';
import type { Race } from '../../engine/types';
import { getPosition, speak, speechRecognitionCtor, startVoice, vibrate, type VoiceSession } from '../../state/device';
import { useStore } from '../../state/store';

export function QuickLog({ race, onToast, bare }: { race: Race; onToast: (s: string) => void; bare?: boolean }) {
  const logIntake = useStore((s) => s.logIntake);
  const addNote = useStore((s) => s.addNote);
  const [listening, setListening] = useState(false);
  const session = useRef<VoiceSession | undefined>(undefined);
  const quick = race.foods.filter((f) => f.quickLog);

  const say = (t: string) => {
    onToast(t);
    speak(t);
  };

  const startListen = async () => {
    if (session.current) return;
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
    const parsed = parseIntake(r.transcript, race.foods);
    const now = Date.now();
    if (parsed.items.length || parsed.waterMl) {
      logIntake(race.id, [
        ...parsed.items.map((i) => ({ time: now, foodItemId: i.foodId, quantity: i.quantity, source: 'voice' as const, status: 'done' as const })),
        ...(parsed.waterMl ? [{ time: now, waterMl: parsed.waterMl, quantity: 1, source: 'voice' as const, status: 'done' as const }] : []),
      ]);
    }
    if (!parsed.items.length && !parsed.waterMl) {
      addNote(race.id, { time: now, kind: 'voice_unparsed', text: r.transcript || undefined, audioDataUrl: r.audioDataUrl });
      say(r.transcript ? `Didn't match "${r.transcript}". Saved to fix after the race.` : "Didn't catch that. Saved the audio to fix after the race.");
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
        className={`btn btn-xl voice ${listening ? 'listening' : ''}`}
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
        {listening ? 'Listening… let go when done' : '🎙 Hold to say what you ate'}
      </button>
      {!speechRecognitionCtor() && <p className="muted small">No speech recognition in this browser. Voice notes are saved as audio for later.</p>}
    </section>
  );
}
