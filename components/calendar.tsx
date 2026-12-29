'use client';
import { useEffect, useRef } from 'react';
import { outlookLink } from '@/lib/outlook';
export function AddCalendar({ t }: { t: any }) {
  const box = useRef<HTMLDetailsElement>(null), shut = () => { if (box.current) box.current.open = false; };
  useEffect(() => {
    const out = (e: Event) => { if (!box.current?.contains(e.target as globalThis.Node)) shut(); }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') shut(); };
    addEventListener('pointerdown', out); addEventListener('keydown', esc); return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', esc); };
  }, []);
  const go = { target: '_blank', rel: 'noopener noreferrer', onClick: shut };
  return <details className="cal" ref={box}><summary className="btn">Add to calendar</summary><div>
    <a href={outlookLink(t, 'work')} {...go}>Outlook, work or school<span>Opens the closing date. Press Save there.</span></a>
    <a href={outlookLink(t, 'personal')} {...go}>Outlook.com, personal<span>Opens the closing date. Press Save there.</span></a>
    <a href={`/api/calendar?tender=${t.id}`} onClick={shut}>Download a file (.ics)<span>All dates of this tender, for any calendar.</span></a></div></details>;
}
