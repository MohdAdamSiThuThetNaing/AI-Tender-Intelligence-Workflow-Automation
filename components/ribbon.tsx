'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';

export type Pin = { id: string; title: string; mine: boolean; days: number; date: string };
/** The next weeks as one line, with a pin for each tender. A pin and its row in the list light up together. */
export function Ribbon({ pins, ticks, span, later }: { later: number; pins: Pin[]; ticks: number[]; span: number }) {
  const [on, setOn] = useState('');
  useEffect(() => {
    const f = (e: Event) => setOn((e.target as Element).closest?.('[data-tid]')?.getAttribute('data-tid') ?? '');
    addEventListener('mouseover', f); addEventListener('focusin', f);
    return () => { removeEventListener('mouseover', f); removeEventListener('focusin', f); };
  }, []);
  useEffect(() => { const x = document.querySelectorAll(`li[data-tid="${on}"]`); x.forEach((e) => e.classList.add('lit')); return () => x.forEach((e) => e.classList.remove('lit')); }, [on]);
  const groups: { at: number; date: string; pins: Pin[] }[] = [];
  for (const p of pins) { const g = groups.at(-1); if (g && g.date === p.date) g.pins.push(p); else groups.push({ at: (Math.max(p.days, 0) / span) * 100, date: p.date, pins: [p] }); }
  // A date label is left out when it would touch the one before it.
  let last = 7; const label = groups.map((g) => { if (g.at - last < 8) return false; last = g.at; return true; });
  const lit = pins.find((p) => p.id === on);
  return <section className="card ribbon" aria-label="Closing dates"><div className="rb"><div className="rb-days" />{ticks.map((d) => <span key={d} className="rb-week" style={{ left: `${(d / span) * 100}%` }} />)}<span className="rb-now" aria-hidden="true">Today</span>
    {groups.map((g, i) => <div key={g.date} className="rb-group" style={{ left: `${g.at}%` }}>{g.pins.map((p) => <Link key={p.id} data-tid={p.id} href={`/tenders/${p.id}`} className={`pin ${p.days < 7 ? 'soon' : p.mine ? 'mine' : ''} ${p.id === on ? 'lit' : ''}`} aria-label={`${p.title}, closes ${p.date}`} />)}{label[i] && <small aria-hidden="true">{g.date}</small>}</div>)}</div>
    <div className="rb-read soft" aria-hidden="true"><p className={lit ? 'away' : ''}>Each pin is a tender on its closing date. Blue needs you, grey is with other people, and red closes within 7 days.{later > 0 && ` ${later} more close after 60 days.`}</p>{lit && <p className="lit-name"><strong>{lit.title}</strong> closes {lit.date}</p>}</div></section>;
}
