'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { fmtClosing } from '@/lib/text';

type Row = { key: string; title: string; note: string; run: () => void };
/** Search or ask from any page (Command K or Ctrl K). It finds tenders and pages, or passes the question to the assistant. */
export function Quick({ pages }: { pages: [string, string][] }) {
  const box = useRef<HTMLDialogElement>(null), router = useRouter();
  const [text, setText] = useState(''), [at, setAt] = useState(0), [tenders, setTenders] = useState<any[]>([]);
  const open = () => {
    if (box.current?.open) return;
    setText(''); setAt(0); box.current?.showModal();
    fetch('/api/tenders').then((r) => (r.ok ? r.json() : null)).then((x) => x && setTenders(x.tenders)).catch(() => {});
  };
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open(); } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); });
  const go = (href: string) => () => { box.current?.close(); router.push(href); };
  const words = text.toLowerCase().split(/\s+/).filter(Boolean), hit = (...x: (string | null)[]) => words.every((w) => x.join(' ').toLowerCase().includes(w));
  const found: Row[] = tenders.filter((t) => hit(t.code, t.title, t.client, t.reference)).slice(0, 6).map((t) => ({ key: t.id, title: t.title, note: fmtClosing(t), run: go(`/tenders/${t.id}`) }));
  const nav: Row[] = pages.filter(([, l]) => hit(l)).map(([h, l]) => ({ key: h, title: l, note: 'Page', run: go(h) }));
  // The question is handed over inside this browser tab, so a link from elsewhere can never ask one.
  const ask: Row[] = text.trim().length > 2 ? [{ key: 'ask', title: `Ask: ${text.trim()}`, note: 'Assistant', run: () => { sessionStorage.setItem('ask', text.trim()); box.current?.close(); router.push('/assistant'); dispatchEvent(new Event('ask')); } }] : [];
  const rows = /\?\s*$/.test(text) ? [...ask, ...found, ...nav] : [...found, ...nav, ...ask], now = Math.min(at, rows.length - 1);
  return <><button className="find" onClick={open} aria-label="Search or ask"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true"><path d="M10.500 4a6.500 6.500 0 100 13 6.500 6.500 0 000-13zM15.500 15.500L20 20" /></svg><span>Search or ask</span><kbd>⌘K</kbd></button>
    <dialog ref={box} className="quick" aria-label="Search or ask" onClick={(e) => { if (e.target === box.current) box.current?.close(); }}>
      <input autoFocus role="combobox" aria-expanded="true" aria-controls="quick-list" aria-activedescendant={rows[now] ? `quick-${now}` : undefined} aria-label="Search or ask" placeholder="Find a tender, or ask a question" value={text} onChange={(e) => { setText(e.target.value); setAt(0); }}
        onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(now + 1, rows.length - 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(now - 1, 0)); } if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); rows[now]?.run(); } }} />
      <ul id="quick-list" role="listbox" aria-label="Results">{rows.map((r, i) => <li key={r.key} id={`quick-${i}`} role="option" aria-selected={i === now} onMouseMove={() => setAt(i)} onClick={r.run}><strong>{r.title}</strong><span className="small soft" style={{ flex: 'none' }}>{r.note}</span></li>)}</ul>
      {!rows.length && <p className="soft">Nothing found. Write a longer question to ask the assistant.</p>}
    </dialog></>;
}
