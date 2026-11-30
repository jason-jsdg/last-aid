// The floating companion, adapted from Endurance Logger's Sadiga button
// (SadigaButton + CompanionRadial, R-SADIGA-021):
//  - a 56px round button that floats (bobs) while idle
//  - TAP (released < 330 ms without moving) opens the main sheet
//  - LONG-PRESS (held 330 ms without moving > 6 px) opens the "compass":
//    an arc of 54px nodes pointing toward the screen centre, with ticks and
//    connectors over a scrim. A node tap runs its action then closes.
//  - DRAG (> 6 px before the hold fires) moves the button; on release it
//    snaps to the nearest side edge and remembers where it lives.
//  - A destructive node is pinned to the counter-clockwise-most slot.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export interface CompanionAction {
  id: string;
  label: string;
  icon: ReactNode;
  destructive?: boolean;
  /** shown as "on" (e.g. Screen on) */
  active?: boolean;
  onClick: () => void;
}

const HOLD_MS = 330;
const MOVE_PX = 6;
const SIZE = 56;
const EDGE = 16;
const NODE = 54;
const STEP_RAD = 0.72;
const PAD_RAD = 0.18;
const TICKS = 20;
const RADII = [112, 128, 144, 160, 176, 200, 224, 248, 272];
const CLEARANCE = 62;
const POS_KEY = 'last-aid.companion';

type Pos = { side: 'left' | 'right'; y: number };

function loadPos(): Pos {
  try {
    const p = JSON.parse(localStorage.getItem(POS_KEY) ?? '');
    if ((p.side === 'left' || p.side === 'right') && typeof p.y === 'number') return p;
  } catch {
    /* storage unavailable */
  }
  return { side: 'right', y: 8 };
}
function savePos(p: Pos) {
  try {
    localStorage.setItem(POS_KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

export function Companion({
  label,
  sheetTitle,
  sheet,
  actions,
}: {
  /** accessible name, e.g. "Quick log" */
  label: string;
  sheetTitle: string;
  /** content of the tap sheet; when undefined, a tap opens the compass instead */
  sheet?: ReactNode;
  actions: CompanionAction[];
}) {
  const [pos, setPos] = useState<Pos>(loadPos);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [pressed, setPressed] = useState(false);
  const [open, setOpen] = useState<'none' | 'sheet' | 'radial'>('none');
  const btn = useRef<HTMLButtonElement>(null);
  const g = useRef<{ x0: number; y0: number; dx: number; dy: number; timer?: number; held: boolean; moved: boolean; id: number } | null>(null);
  const [vw, setVw] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));

  useEffect(() => {
    const on = () => setVw({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  useEffect(() => {
    if (open === 'none') return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen('none');
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);

  const clampY = (y: number) => Math.min(Math.max(y, 8), vw.h - SIZE - 8);
  const left = drag ? drag.x : pos.side === 'right' ? vw.w - SIZE - EDGE : EDGE;
  const top = drag ? drag.y : clampY(pos.y);

  const tap = () => setOpen(sheet ? 'sheet' : 'radial');
  const hold = () => {
    navigator.vibrate?.(15);
    setOpen('radial');
  };

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    btn.current?.setPointerCapture(e.pointerId);
    const r = btn.current!.getBoundingClientRect();
    g.current = { x0: e.clientX, y0: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, held: false, moved: false, id: e.pointerId };
    g.current.timer = window.setTimeout(() => {
      if (g.current && !g.current.moved) {
        g.current.held = true;
        setPressed(false);
        hold();
      }
    }, HOLD_MS);
    setPressed(true);
  };
  const onMove = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || s.held) return;
    if (!s.moved && Math.hypot(e.clientX - s.x0, e.clientY - s.y0) > MOVE_PX) {
      s.moved = true;
      clearTimeout(s.timer);
      setPressed(false);
    }
    if (s.moved) {
      setDrag({
        x: Math.min(Math.max(e.clientX - s.dx, 4), vw.w - SIZE - 4),
        y: Math.min(Math.max(e.clientY - s.dy, 4), vw.h - SIZE - 4),
      });
    }
  };
  const onUp = () => {
    const s = g.current;
    g.current = null;
    setPressed(false);
    if (!s) return;
    clearTimeout(s.timer);
    if (s.moved && drag) {
      const next: Pos = { side: drag.x + SIZE / 2 < vw.w / 2 ? 'left' : 'right', y: clampY(drag.y) };
      setPos(next);
      savePos(next);
      setDrag(null);
      return;
    }
    setDrag(null);
    if (!s.held) tap();
  };
  const onCancel = () => {
    if (g.current) clearTimeout(g.current.timer);
    g.current = null;
    setPressed(false);
    setDrag(null);
  };

  const origin = { x: left + SIZE / 2, y: top + SIZE / 2 };

  return (
    <>
      {open === 'radial' && <Compass origin={origin} vw={vw} actions={actions} onClose={() => setOpen('none')} />}
      {open === 'sheet' && (
        <div className="comp-sheet-wrap">
          <div className="comp-scrim" onPointerDown={() => setOpen('none')} />
          <div className="comp-sheet" role="dialog" aria-label={sheetTitle}>
            <div className="comp-grab" aria-hidden />
            <div className="row between">
              <h2>{sheetTitle}</h2>
              <button className="btn btn-sm" onClick={() => setOpen('none')}>
                Close
              </button>
            </div>
            {sheet}
            <button className="btn btn-ghost full comp-more" onClick={() => setOpen('radial')}>
              More actions (or hold the round button)
            </button>
          </div>
        </div>
      )}
      <button
        ref={btn}
        type="button"
        className={`companion ${pressed ? 'pressed' : ''} ${drag ? 'dragging' : ''} ${open !== 'none' ? 'open' : ''}`}
        style={{ left, top }}
        aria-label={`${label}. Hold for more actions.`}
        aria-haspopup="menu"
        aria-expanded={open !== 'none'}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            tap();
          } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
            e.preventDefault();
            setOpen('radial');
          }
        }}
      >
        <span className="companion-shadow" aria-hidden />
        <span className="companion-disc" aria-hidden>
          <svg viewBox="0 0 512 512" width="30" height="30">
            <path d="M64 384 L192 192 L256 288 L320 160 L448 384 Z" fill="currentColor" />
            <rect x="232" y="56" width="48" height="128" rx="12" fill="var(--text)" />
            <rect x="192" y="96" width="128" height="48" rx="12" fill="var(--text)" />
          </svg>
        </span>
      </button>
    </>
  );
}

interface Layout {
  r: number;
  angles: number[];
  centers: { x: number; y: number }[];
}

/** Adaptive arc: spread nodes across the visible window toward the screen centre; grow the radius when crowded. */
export function layoutCompass(o: { x: number; y: number }, n: number, w: number, h: number, topClear = 44): Layout {
  const base = Math.atan2(h / 2 - o.y, w / 2 - o.x);
  const minX = 36, maxX = w - 36, minY = topClear, maxY = h - 44;
  const inside = (a: number, r: number) => {
    const x = o.x + Math.cos(a) * r, y = o.y + Math.sin(a) * r;
    return x >= minX && x <= maxX && y >= minY && y <= maxY;
  };
  let chosen: { r: number; start: number; step: number } | undefined;
  for (const r of RADII) {
    let lo = base, hi = base;
    if (inside(base, r)) {
      while (lo - 0.02 > base - Math.PI && inside(lo - 0.02, r)) lo -= 0.02;
      while (hi + 0.02 < base + Math.PI && inside(hi + 0.02, r)) hi += 0.02;
    }
    const minStep = 2 * Math.asin(Math.min(1, CLEARANCE / 2 / r));
    const step = n > 1 ? Math.min(STEP_RAD, (hi - lo) / (n - 1)) : 0;
    const span = step * (n - 1);
    let start = base - span / 2;
    start = Math.min(Math.max(start, lo), hi - span);
    chosen = { r, start, step };
    if (n === 1 || step >= minStep) break;
    // still crowded at the largest radius: use the minimum spacing and let the clamp help
    if (r === RADII[RADII.length - 1]) {
      const span2 = minStep * (n - 1);
      chosen = { r, start: Math.min(Math.max(base - span2 / 2, lo), Math.max(lo, hi - span2)), step: minStep };
    }
  }
  const { r, start, step } = chosen!;
  const angles = Array.from({ length: n }, (_, i) => start + i * step);
  const centers = angles.map((a) => ({
    x: Math.min(Math.max(o.x + Math.cos(a) * r, minX), maxX),
    y: Math.min(Math.max(o.y + Math.sin(a) * r, minY), maxY),
  }));
  return { r, angles, centers };
}

function Compass({ origin, vw, actions, onClose }: { origin: { x: number; y: number }; vw: { w: number; h: number }; actions: CompanionAction[]; onClose: () => void }) {
  // Destructive first = smallest angle = counter-clockwise-most slot.
  const items = [...actions].sort((a, b) => (a.destructive ? 0 : 1) - (b.destructive ? 0 : 1));
  const { r, angles, centers } = layoutCompass(origin, items.length, vw.w, vw.h);
  const [shown, setShown] = useState(false);
  const first = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const id = requestAnimationFrame(() => setShown(true));
    first.current?.focus({ preventScroll: true });
    return () => cancelAnimationFrame(id);
  }, []);
  if (!items.length) return null;
  const a1 = Math.min(...angles) - PAD_RAD;
  const a2 = Math.max(...angles) + PAD_RAD;
  const pt = (a: number, rr: number) => `${origin.x + Math.cos(a) * rr} ${origin.y + Math.sin(a) * rr}`;
  const ticks = Array.from({ length: TICKS }, (_, i) => a1 + ((a2 - a1) * i) / (TICKS - 1));

  return (
    <div className={`compass ${shown ? 'shown' : ''}`} role="menu" aria-label="More actions">
      <div className="comp-scrim" onPointerDown={onClose} />
      <svg className="compass-lines" width={vw.w} height={vw.h} aria-hidden>
        <path d={`M ${pt(a1, r)} A ${r} ${r} 0 ${a2 - a1 > Math.PI ? 1 : 0} 1 ${pt(a2, r)}`} className="compass-arc" />
        {ticks.map((a, i) => (
          <line key={i} x1={origin.x + Math.cos(a) * r} y1={origin.y + Math.sin(a) * r} x2={origin.x + Math.cos(a) * (r + (i % 3 === 0 ? 6 : 3))} y2={origin.y + Math.sin(a) * (r + (i % 3 === 0 ? 6 : 3))} className="compass-tick" />
        ))}
        {centers.map((c, i) => (
          <line key={i} x1={origin.x} y1={origin.y} x2={c.x} y2={c.y} className="compass-conn" />
        ))}
      </svg>
      {items.map((it, i) => (
        <button
          key={it.id}
          ref={i === 0 ? first : undefined}
          role="menuitem"
          className={`compass-node ${it.destructive ? 'destructive' : ''} ${it.active ? 'active' : ''}`}
          style={{ left: centers[i].x - NODE / 2, top: centers[i].y - NODE / 2, transitionDelay: `${i * 50}ms` }}
          onClick={() => {
            it.onClick();
            onClose();
          }}
        >
          <span className="compass-icon" aria-hidden>
            {it.icon}
          </span>
          <span className="compass-label">{it.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Lucide-style 2px stroke glyphs, inlined so they work offline. */
const I = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);
export const Icons = {
  undo: <I d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />,
  clock: <I d="M12 6v6l4 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0" />,
  sun: <I d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0" />,
  skip: <I d="m5 4 10 8-10 8V4zM19 5v14" />,
  settings: <I d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />,
  flag: <I d="M4 22V15M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />,
  chart: <I d="M3 3v18h18M7 16l4-4 4 4 5-6" />,
  frown: <I d="M16 16s-1.5-2-4-2-4 2-4 2M9 9h.01M15 9h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0" />,
};
