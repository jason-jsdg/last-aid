import { useEffect, useState, type ReactNode } from 'react';
import { doseFor } from '../../engine/alarms';
import { parseIntake } from '../../engine/voice';
import type { Race } from '../../engine/types';
import { isStandalone, localVoiceAvailable, notify, offlineReady, requestNotifications, speak, speechRecognitionCtor, startVoice, vibrate, type VoiceSession } from '../../state/device';
import { useStore } from '../../state/store';
import { MicStatus, useMic } from '../MicStatus';
import { Badge, Section } from '../kit';

export function ChecklistTab({ race }: { race: Race }) {
  const update = useStore((s) => s.update);
  const tick = (k: string, v: boolean) => update(race.id, (r) => ({ ...r, checklist: { ...r.checklist, [k]: v } }));
  const [auto, setAuto] = useState<Record<string, boolean | undefined>>({});
  const [voiceText, setVoiceText] = useState<string>();
  const [session, setSession] = useState<VoiceSession>();
  const [online, setOnline] = useState(navigator.onLine);
  const [mic, askMic] = useMic();
  const [stt, setStt] = useState<{ ok: boolean; text: string }>();
  const testStt = async () => {
    setStt({ ok: false, text: 'Checking…' });
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 35_000);
      const res = await fetch('./api/health', { cache: 'no-store', signal: ctl.signal }).finally(() => clearTimeout(t));
      const b = (await res.json()) as { configured?: boolean; ok?: boolean; via?: string; model?: string; status?: number; message?: string };
      if (!b.configured) setStt({ ok: false, text: 'No key yet. Add GEMINI_API_KEY in Cloudflare (Workers & Pages, last-aid, Settings, Variables and Secrets).' });
      else if (b.ok) setStt({ ok: true, text: `Working (${b.model ?? 'Gemini'} via ${b.via === 'vertex-ai' ? 'Vertex AI' : 'Gemini API'}). Voice logs will be turned into text.` });
      else if (b.status === 401 || b.status === 403 || b.status === 400)
        setStt({ ok: false, text: `Google refused the key (${b.status}): ${b.message ?? 'no reason given'}` });
      else if (b.status === 429 || (b.status ?? 0) >= 500)
        setStt({ ok: false, text: `Your key works, but Google is busy right now (${b.status}). Try again in a minute. Voice notes wait and retry by themselves.` });
      else setStt({ ok: false, text: `Speech-to-text failed (${b.status}): ${b.message ?? 'no reason given'}` });
    } catch (e) {
      setStt({ ok: false, text: !navigator.onLine ? 'You’re offline. Run this test with signal.' : (e as Error)?.name === 'AbortError' ? 'Google took too long to answer. Try again in a minute.' : 'Couldn’t reach the Last Aid server.' });
    }
  };

  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    window.addEventListener('online', on);
    window.addEventListener('offline', on);
    (async () => {
      const persisted = (await navigator.storage?.persisted?.()) ?? false;
      setAuto({
        installed: isStandalone(),
        offline: await offlineReady(),
        notifications: 'Notification' in window ? Notification.permission === 'granted' : false,
        storage: persisted,
        localVoice: localVoiceAvailable(),
      });
    })();
    window.speechSynthesis?.addEventListener?.('voiceschanged', () => setAuto((a) => ({ ...a, localVoice: localVoiceAvailable() })));
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', on);
    };
  }, []);

  useEffect(() => {
    if (!online && !race.checklist.airplane) tick('airplane', true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);

  const Item = ({ k, title, autoOk, children }: { k: string; title: string; autoOk?: boolean; children: ReactNode }) => {
    const done = autoOk || !!race.checklist[k];
    return (
      <li className={`check-item ${done ? 'done' : ''}`}>
        <label className="row gap">
          <input type="checkbox" checked={done} disabled={autoOk} onChange={(e) => tick(k, e.target.checked)} />
          <b>{title}</b>
          {autoOk && <Badge tone="ok">checked</Badge>}
        </label>
        <div className="check-body">{children}</div>
      </li>
    );
  };

  const total = 9;
  const doneCount = [
    auto.installed || race.checklist.installed,
    auto.offline || race.checklist.offline,
    race.checklist.airplane,
    auto.notifications || race.checklist.notifications,
    race.checklist.lockscreen,
    race.checklist.focus,
    race.checklist.watch,
    auto.localVoice || race.checklist.localVoice,
    race.checklist.voiceLog,
  ].filter(Boolean).length;

  return (
    <Section title={`Pre-race checklist (${doneCount}/${total})`}>
      <p className="muted small">Do this a day or two before the race, with the phone you&rsquo;ll carry. Status: {online ? 'online' : <b>offline (airplane mode)</b>}.</p>
      <ol className="checklist">
        <Item k="installed" title="Install Last Aid on your home screen" autoOk={auto.installed}>
          iPhone: Safari share button, Add to Home Screen. Android: Chrome menu, Install app. Then open it from the home screen icon.
        </Item>
        <Item k="offline" title="App is saved for offline use" autoOk={auto.offline}>
          Opening the app once online caches it. {auto.offline === false && 'Not cached yet. Reload once while online.'}
        </Item>
        <Item k="airplane" title="Airplane-mode test: the app opens and works">
          Turn on airplane mode, close the app fully, open it again, open your race and try the card. This box ticks itself when the app runs offline.
        </Item>
        <Item k="notifications" title="Notifications allowed" autoOk={auto.notifications}>
          <button
            className="btn btn-sm"
            onClick={async () => {
              const p = await requestNotifications();
              setAuto((a) => ({ ...a, notifications: p === 'granted' }));
            }}
          >
            Allow notifications
          </button>
        </Item>
        <Item k="lockscreen" title="An alarm gets through with the screen locked">
          <button
            className="btn btn-sm"
            onClick={() => {
              setTimeout(() => {
                vibrate([400, 150, 400]);
                speak(doseFor(race, 'carbs').speech, { interrupt: false });
                void notify('Last Aid test alarm', doseFor(race, 'carbs').text, { tag: 'test', vibrate: [400, 150, 400] });
              }, 30_000);
            }}
          >
            Fire a test alarm in 30 s
          </button>
          <p className="muted small">
            Tap, put the phone in airplane mode and lock it, wait. Web apps can&rsquo;t wake a closed app, so keep Last Aid open (on screen or as the
            last app used). Android delivers these with the screen off; on iPhone, keep the app in the foreground or use the screen-on option in
            race mode.
          </p>
        </Item>
        <Item k="focus" title="Do Not Disturb and Focus let Last Aid through">
          iPhone: Settings, Focus, pick each Focus you use, Apps, add your browser or Last Aid. Android: Settings, Notifications, Do Not Disturb, Apps,
          add your browser. Then repeat the test alarm with Focus on.
        </Item>
        <Item k="watch" title="The watch mirrors the alarm">
          Apple Watch and Garmin show phone notifications over Bluetooth, no internet needed. Check the test alarm buzzes on the watch. On Garmin, allow
          notifications from your browser in Garmin Connect.
        </Item>
        <Item k="localVoice" title="Read-aloud works offline" autoOk={auto.localVoice}>
          <button className="btn btn-sm" onClick={() => speak('Next: Coyote Wash. 9.6 miles. Take 6 gels and fill everything.')}>
            Test voice
          </button>{' '}
          {auto.localVoice === false && <span className="warn-text">No on-device voice found. Download one in your phone&rsquo;s text-to-speech settings.</span>}
        </Item>
        <Item k="stt" title="Speech-to-text server works" autoOk={stt?.ok}>
          <button className="btn btn-sm" onClick={testStt}>
            Test
          </button>
          {stt && <p className={stt.ok ? 'ok-text small' : 'warn-text small'}>{stt.text}</p>}
          <p className="muted small">Voice logs are turned into text by Gemini. Needs signal for the test. During a run, clips wait for signal.</p>
        </Item>
        <Item k="voiceLog" title="Voice logging works in airplane mode (optional)">
          <MicStatus state={mic} ask={askMic} />
          {mic === 'granted' && <p className="ok-text small">🎙 Microphone allowed.</p>}
          {speechRecognitionCtor() ? (
            <>
              <button
                className={`btn btn-sm ${session ? 'btn-primary' : ''}`}
                disabled={mic === 'denied' || mic === 'unsupported'}
                onClick={async () => {
                  if (session) {
                    const r = await session.stop();
                    setSession(undefined);
                    const p = parseIntake(r.transcript, race.foods);
                    setVoiceText(r.transcript ? `Heard "${r.transcript}". Matched: ${p.items.map((i) => `${i.quantity} ${i.name}`).join(', ') || 'nothing'}.` : `Nothing heard${r.error ? ` (${r.error})` : ''}. Audio is still saved when this happens in a race.`);
                  } else {
                    setVoiceText(undefined);
                    setSession(await startVoice());
                  }
                }}
              >
                {session ? 'Stop' : 'Start listening'}
              </button>
              <span className="muted small"> Say &ldquo;two gels and a Tailwind&rdquo;.</span>
              {voiceText && <p>{voiceText}</p>}
              <p className="muted small">
                iPhone: download your dictation language (Settings, General, Keyboard, Dictation). Android: install the offline speech model for your
                language. If it fails offline, voice notes are saved as audio to fix after the race.
              </p>
            </>
          ) : (
            <span className="muted">This browser has no speech recognition. Voice notes will be saved as audio clips instead.</span>
          )}
        </Item>
      </ol>
      <h3>Battery</h3>
      <ul className="muted small">
        <li>Use airplane mode and low-power mode between aid stations. Manual taps need no GPS.</li>
        <li>Auto-arrival by GPS is off by default because it drains the battery.</li>
        <li>Keep the screen-on option off unless your phone stops alarms when locked.</li>
      </ul>
    </Section>
  );
}
