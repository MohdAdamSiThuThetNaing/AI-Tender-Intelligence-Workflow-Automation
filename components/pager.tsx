'use client';
import Link from 'next/link';
import { useState } from 'react';
import { range } from '@/lib/label';

export type PageInfo = { label: string; flag?: boolean };
type Props = { pages: PageInfo[]; at: number; total: number; size: number; noun: string; hrefs?: string[]; pick?: (n: number) => void };
/** Each bar is one page. It says what the page holds, such as its closing dates, so people go to a date and not to a number. */
export function Pager({ pages, at, total, size, noun, hrefs, pick }: Props) {
  const [over, setOver] = useState<number | null>(null);
  if (pages.length < 2) return null;
  const see = Math.min(over ?? at, pages.length - 1), go = (n: number, name: string, inside: React.ReactNode, props: object = {}) => hrefs ? <Link key={name} href={hrefs[n]} scroll={false} {...props}>{inside}</Link> : <button key={name} type="button" onClick={() => pick!(n)} {...props}>{inside}</button>;
  const edge = (n: number, text: string) => n < 0 || n >= pages.length ? <span className="btn edge" aria-disabled="true">{text}</span> : go(n, text, text, { className: 'btn edge' });
  return <nav className="pager" aria-label={`Pages of ${noun}`} onMouseLeave={() => setOver(null)}>
    <p className="pg-read"><strong>{see * size + 1}–{Math.min(total, (see + 1) * size)}</strong> of {total} {noun}<span className="soft">{pages[see].label}</span></p>
    <div className="pg-row">{edge(at - 1, 'Previous')}
      <div className="pg-bars">{pages.map((p, n) => go(n, `p${n}`, <i aria-hidden="true" />, { className: `pg-bar ${p.flag ? 'flag' : ''} ${n < at ? 'before' : ''}`, 'aria-current': n === at ? 'page' : undefined, 'aria-label': `Page ${n + 1}: ${p.label}${p.flag ? ', closes within 7 days' : ''}`, onMouseEnter: () => setOver(n), onFocus: () => setOver(n), onBlur: () => setOver(null) }))}</div>
      {edge(at + 1, 'Next')}</div></nav>;
}

/** Pages for a list that is already in the browser. "focus" opens the page that holds one item. */
export function usePages<T>(list: T[], o: { size: number; noun: string; label: (x: T) => string; flag?: (x: T) => boolean; focus?: (x: T) => boolean; reset?: unknown }) {
  const found = o.focus ? list.findIndex(o.focus) : -1;
  const [n, setN] = useState(found > 0 ? Math.floor(found / o.size) : 0), [was, setWas] = useState(o.reset);
  if (was !== o.reset) { setWas(o.reset); setN(0); }
  const count = Math.max(1, Math.ceil(list.length / o.size)), at = Math.min(n, count - 1);
  const parts = Array.from({ length: count }, (_, i) => list.slice(i * o.size, (i + 1) * o.size));
  return { shown: parts[at] ?? [], pager: <Pager at={at} pick={setN} total={list.length} size={o.size} noun={o.noun} pages={parts.map((p) => ({ label: p.length ? range(o.label(p[0]), o.label(p[p.length - 1])) : '', flag: !!o.flag && p.some(o.flag) }))} /> };
}
/** The same for rows that the server has already drawn. */
export function PagedList({ rows, size, noun }: { rows: { key: string; label: string; flag: boolean; node: React.ReactNode }[]; size: number; noun: string }) {
  const { shown, pager } = usePages(rows, { size, noun, label: (r) => r.label, flag: (r) => r.flag });
  return <>{pager}<ul className="list">{shown.map((r) => r.node)}</ul></>;
}
