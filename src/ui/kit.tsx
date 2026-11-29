import { useEffect, useState, type ReactNode } from 'react';
import { fromC, fromKm, fromM, toC, toKm, toM, type UnitSystem } from '../engine/units';
import { utcToZonedInput, zonedInputToUtc } from '../engine/time';

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

/** Number input that keeps a local draft so typing "1." or "" works. */
export function NumInput({
  value,
  onChange,
  step = 'any',
  min,
  placeholder,
  toDisplay = (x) => x,
  fromDisplay = (x) => x,
  digits = 2,
  className,
  ariaLabel,
}: {
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  step?: number | 'any';
  min?: number;
  placeholder?: string;
  toDisplay?: (x: number) => number;
  fromDisplay?: (x: number) => number;
  digits?: number;
  className?: string;
  ariaLabel?: string;
}) {
  const fmt = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? '' : String(Number(toDisplay(v).toFixed(digits))));
  const [draft, setDraft] = useState(fmt(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(fmt(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, focused]);
  return (
    <input
      className={className}
      aria-label={ariaLabel}
      type="number"
      inputMode="decimal"
      step={step}
      min={min}
      placeholder={placeholder}
      value={draft}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        setDraft(e.target.value);
        const raw = e.target.value.trim();
        if (raw === '') return onChange(undefined);
        const n = Number(raw);
        if (Number.isFinite(n)) onChange(fromDisplay(n));
      }}
    />
  );
}

export function DistInput(p: { value: number | undefined; onChange: (v: number | undefined) => void; units: UnitSystem; ariaLabel?: string }) {
  return p.units === 'metric' ? <NumInput {...p} toDisplay={toKm} fromDisplay={fromKm} digits={2} /> : <NumInput {...p} digits={2} />;
}
export function ElevInput(p: { value: number | undefined; onChange: (v: number | undefined) => void; units: UnitSystem; placeholder?: string; ariaLabel?: string }) {
  return p.units === 'metric' ? <NumInput {...p} toDisplay={toM} fromDisplay={fromM} digits={0} /> : <NumInput {...p} digits={0} />;
}
export function TempInput(p: { value: number | undefined; onChange: (v: number | undefined) => void; units: UnitSystem; ariaLabel?: string }) {
  return p.units === 'metric' ? <NumInput {...p} toDisplay={toC} fromDisplay={fromC} digits={1} /> : <NumInput {...p} digits={0} />;
}
export const distUnit = (u: UnitSystem) => (u === 'metric' ? 'km' : 'mi');
export const elevUnit = (u: UnitSystem) => (u === 'metric' ? 'm' : 'ft');
export const tempUnit = (u: UnitSystem) => (u === 'metric' ? '°C' : '°F');

export function DateTimeInput({ value, tz, onChange, ariaLabel }: { value: number | undefined; tz: string; onChange: (v: number | undefined) => void; ariaLabel?: string }) {
  return (
    <input
      type="datetime-local"
      aria-label={ariaLabel}
      value={value !== undefined && Number.isFinite(value) ? utcToZonedInput(value, tz) : ''}
      onChange={(e) => {
        if (!e.target.value) return onChange(undefined);
        const t = zonedInputToUtc(e.target.value, tz);
        if (Number.isFinite(t)) onChange(t);
      }}
    />
  );
}

/** "30:00" or "30" (hours) or "29:45" → minutes */
export function parseHMM(s: string): number | undefined {
  const t = s.trim();
  if (!t) return undefined;
  const m = t.match(/^(\d+)(?::(\d{1,2}))?$/);
  if (!m) return undefined;
  return Number(m[1]) * 60 + Number(m[2] ?? 0);
}
export function toHMM(min: number | undefined): string {
  if (min === undefined) return '';
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return `${h}:${String(m).padStart(2, '0')}`;
}

export function HMMInput({ value, onChange, placeholder = 'h:mm', ariaLabel }: { value: number | undefined; onChange: (v: number | undefined) => void; placeholder?: string; ariaLabel?: string }) {
  const [draft, setDraft] = useState(toHMM(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(toHMM(value));
  }, [value, focused]);
  return (
    <input
      inputMode="numeric"
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={draft}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        setDraft(e.target.value);
        const v = parseHMM(e.target.value);
        if (v !== undefined || e.target.value.trim() === '') onChange(v);
      }}
    />
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'ok' | 'warn' | 'bad'; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}
