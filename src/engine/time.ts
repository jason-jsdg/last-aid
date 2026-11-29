// Time zone and formatting helpers built on Intl (offline in every browser).

const MIN = 60_000;

/** Offset of `tz` from UTC at instant t, in minutes (e.g. -420 for MST). */
export function tzOffsetMin(t: number, tz: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = Object.fromEntries(dtf.formatToParts(new Date(t)).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour) % 24,
    Number(parts.minute),
    Number(parts.second),
  );
  return Math.round((asUtc - Math.floor(t / 1000) * 1000) / MIN);
}

/** "2026-05-01T06:00" interpreted in tz → epoch ms. */
export function zonedInputToUtc(local: string, tz: string): number {
  const m = local.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return NaN;
  const naive = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let t = naive - tzOffsetMin(naive, tz) * MIN;
  // second pass handles DST transitions
  t = naive - tzOffsetMin(t, tz) * MIN;
  return t;
}

/** epoch ms → "2026-05-01T06:00" in tz, for <input type="datetime-local">. */
export function utcToZonedInput(t: number, tz: string): string {
  const d = new Date(t + tzOffsetMin(t, tz) * MIN);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** "11:40pm" */
export function formatClock(t: number, tz: string): string {
  const d = new Date(t + tzOffsetMin(t, tz) * MIN);
  let h = d.getUTCHours();
  const m = d.getUTCMinutes();
  const ampm = h >= 12 ? 'pm' : 'am';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')}${ampm}`;
}

/** "Sat 11:40pm" */
export function formatDayClock(t: number, tz: string): string {
  const day = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(new Date(t));
  return `${day} ${formatClock(t, tz)}`;
}

/** 250 → "4h10", 45 → "45 min" */
export function formatDuration(min: number): string {
  const total = Math.round(Math.abs(min));
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${h}h${String(m).padStart(2, '0')}`;
}

/** Spoken version: 250 → "4 hours 10 minutes" */
export function speakDuration(min: number): string {
  const total = Math.round(Math.abs(min));
  const h = Math.floor(total / 60);
  const m = total % 60;
  const parts: string[] = [];
  if (h) parts.push(`${h} hour${h === 1 ? '' : 's'}`);
  if (m || !h) parts.push(`${m} minute${m === 1 ? '' : 's'}`);
  return parts.join(' ');
}

/** Spoken clock: "11 40 pm" reads better than "11:40pm" on most voices. */
export function speakClock(t: number, tz: string): string {
  return formatClock(t, tz).replace(':00', ' ').replace(':', ' ').replace(/(am|pm)$/, ' $1');
}

export function crossesMidnight(a: number, b: number, tz: string): boolean {
  const day = (t: number) => Math.floor((t + tzOffsetMin(t, tz) * MIN) / 86_400_000);
  const hour = (t: number) => new Date(t + tzOffsetMin(t, tz) * MIN).getUTCHours();
  return day(b) > day(a) || hour(b) < 5;
}
