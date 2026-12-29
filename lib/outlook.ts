import { fmtClosing, wallClock } from './text';

type T = { code: string; title: string; confidential?: boolean; closing_at: string | Date; closing_has_time: boolean; timezone: string | null };
/** Opens a filled-in event in Outlook on the web. Nothing is saved until the person presses Save there. */
export function outlookLink(t: T, kind: 'work' | 'personal') {
  const end = new Date(t.closing_at), day = wallClock(end, t.timezone ?? 'UTC').slice(0, 10);
  // The title of a confidential tender stays out of the address. Times are in UTC: Outlook has read other offsets wrongly.
  const when: Record<string, string> = t.closing_has_time ? { startdt: new Date(+end - 1_800_000).toISOString(), enddt: end.toISOString() } : { allday: 'true', startdt: day, enddt: new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10) };
  const p = { path: '/calendar/action/compose', rru: 'addevent', subject: `Tender closes: ${t.confidential ? t.code : t.title}`, body: `${t.code}. Closing: ${fmtClosing(t)}`, ...when };
  return `https://${kind === 'work' ? 'outlook.office.com' : 'outlook.live.com'}/calendar/0/deeplink/compose?${Object.entries(p).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}
