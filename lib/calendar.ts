import type { User } from './auth';
import { q, type Row } from './db';
import { listTenders } from './register';
import { getSettings } from './settings';
import { fmtClosing, wallClock } from './text';
import { CLOSED, loadTender, STAGES, type Stage } from './workflow';

const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d+/g, '');
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, '\\$&');
/** Lines may have at most 75 bytes. A character is never cut in two. */
const fold = (s: string) => { let out = '', n = 0; for (const c of s) { const b = Buffer.byteLength(c); if (n + b > 73) { out += '\r\n '; n = 1; } out += c; n += b; } return out; };
type Event = { uid: string; at: Date; allDay?: string; title: string; text: string; seq: number; hours: number };

export function ics(events: Event[]) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tender Buddy 2027//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}@tender-buddy-2027`, `DTSTAMP:${stamp(new Date())}`, `SEQUENCE:${e.seq}`);
    if (e.allDay) { const next = new Date(Date.parse(e.allDay) + 86_400_000).toISOString().slice(0, 10); lines.push(`DTSTART;VALUE=DATE:${e.allDay.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${next.replace(/-/g, '')}`); }
    else lines.push(`DTSTART:${stamp(new Date(+e.at - 1_800_000))}`, `DTEND:${stamp(e.at)}`); // the entry ends at the deadline
    lines.push(`SUMMARY:${esc(e.title)}`, `DESCRIPTION:${esc(e.text)}`, 'CLASS:PRIVATE', 'TRANSP:TRANSPARENT', 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)}`, `TRIGGER:-PT${e.hours}H`, 'END:VALARM', 'END:VEVENT');
  }
  return [...lines, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}

/** The dates of one tender, or of all open tenders that this person may see. */
export async function calendar(user: User, id?: string) {
  const s = await getSettings(), now = Date.now(), out: Event[] = [];
  const list: Row[] = id ? [await loadTender(user, id)] : (await listTenders(user, { stage: 'open' }));
  const packs = await q(`select tender_id, content->'internalDeadlines' as dates from packages where kind = 'proposal' and tender_id = any($1)`, [list.map((t) => t.id)]);
  for (const t of list.filter((x) => !CLOSED.includes(x.stage) && x.stage !== 'awaiting')) {
    const about = `${t.code}\nClient: ${t.client ?? 'not stated'}\nStage: ${STAGES[t.stage as Stage]}`, seq = t.version;
    if (t.closing_at && +t.closing_at > now) out.push({ uid: `${t.id}-closing`, at: t.closing_at, ...(t.closing_has_time ? {} : { allDay: wallClock(t.closing_at, t.timezone ?? 'UTC').slice(0, 10) }), title: `Tender closes: ${t.title}`, text: `${about}\nClosing: ${fmtClosing(t as any)}${t.timezone_assumed ? '\nThe timezone is assumed. Check it.' : ''}`, seq, hours: 48 });
    if (t.stage === 'pursuit' || t.stage === 'go_no_go') { const at = new Date(+t.stage_since + s.reminders.secondHours * 3_600_000); if (+at > now) out.push({ uid: `${t.id}-${t.stage}`, at, title: `Decide ${t.stage === 'pursuit' ? 'pursue or decline' : 'Go or No-Go'}: ${t.title}`, text: about, seq, hours: 4 }); }
    if (['proposal', 'submission'].includes(t.stage)) (packs.find((p) => p.tender_id === t.id)?.dates ?? []).forEach((d: any, i: number) => { if (Date.parse(d.due) > now) out.push({ uid: `${t.id}-internal-${i}`, at: new Date(d.due), title: `${d.task}: ${t.title}`, text: about, seq, hours: 24 }); });
  }
  return { count: out.length, text: ics(out) };
}
