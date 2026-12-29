'use client';
import { useEffect, useRef } from 'react';
import { outlookLink } from '@/lib/outlook';
import { daysLeft } from '@/lib/text';

const Icon = ({ d, size = 20 }: { d: string; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const CAL = 'M4 6h16v14H4zM4 10.500h16M8 3.500v4M16 3.500v4M12 13v4.500M9.750 15.250h4.500';
const WORK = 'M4 8h16v11H4zM9 8V5h6v3M4 13h16', HOME = 'M12 12a4 4 0 100-8 4 4 0 000 8M4.500 20.500c.8-4 3.800-6 7.500-6s6.700 2 7.500 6', FILE = 'M12 4v11M7.500 11l4.500 4.500 4.500-4.500M4.500 20h15', OUT = 'M8 16L17 7M9.500 7H17v7.500';

/** The menu first shows the entry as it will look in the calendar, then the places where it can go. */
export function AddCalendar({ t }: { t: any }) {
  const box = useRef<HTMLDetailsElement>(null), shut = () => { if (box.current) box.current.open = false; };
  useEffect(() => {
    const out = (e: Event) => { if (!box.current?.contains(e.target as globalThis.Node)) shut(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && box.current?.open) { shut(); box.current.querySelector('summary')?.focus(); } };
    addEventListener('pointerdown', out); addEventListener('keydown', esc); return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', esc); };
  }, []);
  const at = new Date(t.closing_at), part = (o: object) => new Intl.DateTimeFormat('en-AU', { timeZone: t.timezone || 'UTC', ...o }).format(at), left = Math.floor(daysLeft(at) ?? 0);
  const go = { target: '_blank', rel: 'noopener noreferrer', onClick: shut };
  const row = (d: string, name: string, text: string, end?: string) => <><span className="cal-ico"><Icon d={d} /></span><span><b>{name}</b><small>{text}</small></span>{end && <Icon d={end} size={16} />}</>;
  return <details className="cal" ref={box}><summary className="btn"><Icon d={CAL} size={19} />Add to calendar<span className="cal-turn"><Icon d="M7 10l5 5 5-5" size={16} /></span></summary>
    <div className="cal-menu"><div className="cal-event"><div className="cal-day"><small>{part({ weekday: 'short' })}</small><b>{part({ day: 'numeric' })}</b><small>{part({ month: 'short' })}</small></div>
      <div><strong>Tender closes</strong><span>{t.closing_has_time ? part({ hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) : 'All day. The time is not stated.'}</span><span>{left < 1 ? 'Less than a day left' : `${left} day${left === 1 ? '' : 's'} left`}</span></div></div>
      <a href={outlookLink(t, 'work')} {...go}>{row(WORK, 'Outlook for work', 'Work or school account', OUT)}</a>
      <a href={outlookLink(t, 'personal')} {...go}>{row(HOME, 'Outlook.com', 'Personal account', OUT)}</a>
      <a href={`/api/calendar?tender=${t.id}`} onClick={shut}>{row(FILE, 'Calendar file', 'All dates of this tender (.ics)')}</a>
      <p>In Outlook, check the entry and press Save.</p></div></details>;
}
