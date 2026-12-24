export const normRef = (s?: string | null) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const words = (s?: string | null) => (s ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\b(the|of|and|for|to|a|council|pty|ltd|limited)\b/g, ' ').replace(/\s+/g, ' ').trim();

/** 0..1 similarity of two short texts (shared letter pairs). */
export function similar(a?: string | null, b?: string | null) {
  const x = words(a), y = words(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const grams = (s: string) => { const m = new Map<string, number>(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) ?? 0) + 1); } return m; };
  const A = grams(x), B = grams(y);
  let hit = 0, n = 0;
  for (const [g, c] of A) { hit += Math.min(c, B.get(g) ?? 0); n += c; }
  for (const c of B.values()) n += c;
  return n ? (2 * hit) / n : 0;
}

/** "2027-01-20T14:00" on a wall clock in tz -> the exact moment in UTC. */
export function zonedToUtc(local: string, tz: string): Date {
  const m = local.match(/^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d))?/);
  if (!m) throw new Error(`Bad date ${local}`);
  const wanted = Date.UTC(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 23, m[4] ? +m[5] : 59);
  let t = wanted;
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(t)).map((x) => [x.type, +x.value]));
    t += wanted - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  }
  return new Date(t);
}
/** A timezone written beside the closing time wins over anything guessed from the location. */
const WRITTEN: Record<string, string> = { AEST: 'Australia/Brisbane', AEDT: 'Etc/GMT-11', AWST: 'Australia/Perth', ACST: 'Australia/Darwin', NZST: 'Etc/GMT-12', NZDT: 'Etc/GMT-13', ICT: 'Asia/Bangkok', UTC: 'UTC', GMT: 'UTC' };
export const writtenTz = (quote: string) => WRITTEN[quote.match(/\b(AEST|AEDT|AWST|ACST|NZST|NZDT|ICT|UTC|GMT)\b/)?.[1] ?? ''];
/** The date and time on the clock in tz, as YYYY-MM-DDTHH:MM. */
export function wallClock(d: Date, tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export const validTz = (tz?: string | null) => { if (!tz) return false; try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };

export function fmtClosing(t: { closing_at: Date | string | null; closing_has_time?: boolean; timezone?: string | null }) {
  if (!t.closing_at) return 'Not stated';
  const tz = t.timezone || 'UTC';
  const d = new Date(t.closing_at);
  return new Intl.DateTimeFormat('en-AU', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric', ...(t.closing_has_time ? { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' } : {}) }).format(d) + (t.closing_has_time ? '' : ' (time not stated)');
}
export const daysLeft = (d: Date | string | null) => (d ? (new Date(d).getTime() - Date.now()) / 86_400_000 : null);
