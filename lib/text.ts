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

/** The numbers in a text. "AUD 260,000" gives 260000. */
export const figures = (s?: string | null) => ((s ?? '').replace(/(\d)[, ](?=\d{3}\b)/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []);
/** The same statement in almost the same words. Another number makes it another statement: a fee limit of 260,000 is not one of 280,000. */
export const sameStatement = (a: string, b: string) => similar(a, b) > 0.92 && figures(a).sort().join() === figures(b).sort().join();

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
const WRITTEN: Record<string, string> = { AEST: 'Australia/Brisbane', AEDT: 'Etc/GMT-11', AWST: 'Australia/Perth', ACST: 'Australia/Darwin', ACDT: 'Australia/Adelaide', NZST: 'Etc/GMT-12', NZDT: 'Etc/GMT-13', ICT: 'Asia/Bangkok' };
const HALF: Record<string, string> = { '+5:30': 'Asia/Kolkata', '+6:30': 'Asia/Yangon', '+9:30': 'Australia/Darwin', '+10:30': 'Australia/Adelaide' };
/** A name such as ACDT comes first. "UTC+10:30" is an offset and must never be read as plain UTC. */
export function writtenTz(quote: string) {
  const name = quote.match(/\b(AEST|AEDT|AWST|ACST|ACDT|NZST|NZDT|ICT)\b/)?.[1];
  if (name) return WRITTEN[name];
  const m = quote.match(/\b(?:UTC|GMT)\b(?:\s*([+\u2212-])\s*(\d{1,2})(?::?(\d\d))?)?/);
  if (!m) return undefined;
  if (!m[1] || (+m[2] === 0 && !+(m[3] ?? 0))) return 'UTC';
  const plus = m[1] === '+';
  if (+(m[3] ?? 0)) return HALF[`${plus ? '+' : '-'}${+m[2]}:${m[3]}`];
  return +m[2] <= 12 || (plus && +m[2] <= 14) ? `Etc/GMT${plus ? '-' : '+'}${+m[2]}` : undefined; // the sign is the other way round in these names
}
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
