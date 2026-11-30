import { useEffect, useState } from 'react';
import { micPermission, requestMic, watchMicPermission, type MicState } from '../state/device';

export function useMic(): [MicState, () => Promise<MicState>, (s: MicState) => void] {
  const [state, setState] = useState<MicState>('unknown');
  useEffect(() => {
    let live = true;
    micPermission().then((s) => live && setState(s));
    const stop = watchMicPermission((s) => live && setState(s));
    return () => {
      live = false;
      stop();
    };
  }, []);
  const ask = async () => {
    const s = await requestMic();
    setState(s);
    return s;
  };
  return [state, ask, setState];
}

function isAndroid() {
  return /Android/i.test(navigator.userAgent);
}
function isIos() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent);
}

/** Step-by-step taps to turn the microphone back on. Web pages can't open phone settings directly. */
export function MicSteps() {
  if (isIos()) {
    return (
      <ol className="mic-steps">
        <li>Open the iPhone <b>Settings</b> app.</li>
        <li>Scroll to <b>Safari</b> (or the browser you use), tap <b>Microphone</b>, choose <b>Allow</b> or <b>Ask</b>.</li>
        <li>Come back to Last Aid and tap <b>Check again</b>.</li>
      </ol>
    );
  }
  return (
    <>
      <p className="muted small">Two places can block it. Check both.</p>
      <ol className="mic-steps">
        <li>
          <b>The site:</b> open {location.host} in your browser, tap the icon at the left of the address bar (a lock or sliders), then{' '}
          <b>Permissions</b> or <b>Site settings</b>, then <b>Microphone</b>, and choose <b>Allow</b>.
        </li>
        {isAndroid() && (
          <li>
            <b>The phone:</b> open Android <b>Settings</b>, <b>Apps</b>, your browser (for example <b>Brave</b>), <b>Permissions</b>, <b>Microphone</b>,
            and choose <b>Allow only while using the app</b>.
          </li>
        )}
        <li>
          Come back to Last Aid and tap <b>Check again</b>.
        </li>
      </ol>
    </>
  );
}

/**
 * Shows when the microphone can't record, with a way to fix it.
 * Renders nothing when it is allowed.
 */
export function MicStatus({ state, ask, compact, openSteps }: { state: MicState; ask: () => Promise<MicState>; compact?: boolean; openSteps?: boolean }) {
  const [openState, setOpen] = useState(false);
  const open = openState || !!openSteps;
  if (state === 'granted' || state === 'unknown') return null;
  if (state === 'unsupported') {
    return <p className="mic-status warn small">🎙✕ This phone or browser has no microphone access. Voice logging is off.</p>;
  }
  if (state === 'prompt') {
    return (
      <div className="mic-status">
        <span>🎙 Microphone not allowed yet.</span>
        <button className="btn btn-sm" onClick={() => void ask()}>
          Allow microphone
        </button>
      </div>
    );
  }
  return (
    <div className="mic-status blocked" role="alert">
      <div className="row between gap wrap">
        <span>
          <b>🎙✕ Microphone blocked.</b> {compact ? '' : 'Voice logging can’t record.'}
        </span>
        <span className="row gap">
          <button className="btn btn-sm" onClick={() => setOpen(!open)} aria-expanded={open}>
            How to allow
          </button>
          <button
            className="btn btn-sm"
            onClick={async () => {
              const s = await ask();
              if (s !== 'granted') setOpen(true);
            }}
          >
            Check again
          </button>
        </span>
      </div>
      {open && <MicSteps />}
    </div>
  );
}
