'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Quick } from './quick';

export async function send(url: string, data?: unknown, method = 'POST') {
  const form = data instanceof FormData;
  let r: Response;
  try { r = await fetch(url, { method, headers: form || method === 'GET' ? {} : { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : form ? data : JSON.stringify(data ?? {}) }); }
  catch { throw new Error('The server could not be reached. Check your connection and try again.'); }
  if (r.status === 401 && !url.endsWith('/login')) { location.href = '/login'; throw new Error('Please sign in.'); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(j?.error?.message ?? 'Something went wrong.'), { status: r.status });
  return j;
}
export const Fail = ({ text }: { text?: string }) => <div role="alert">{text ? <p className="note bad">{text}</p> : null}</div>;

const ICON: Record<string, string> = {
  '/': 'M4 11l8-6.500 8 6.500M6 9.500V20h12V9.500M10 20v-5h4v5', '/register': 'M4 5h16v14H4zM4 10h16M4 14.500h16M10 10v9',
  '/overview': 'M4 20h16M6 20v-6M12 20V4M18 20v-10',
  '/inbox': 'M4 5h16v14H4zM4 14h4.500l1.500 2.500h4l1.500-2.500H20',
  '/agents': 'M12 3v4M7 7h10v9H7zM10 11v1.500M14 11v1.500M4 10v4M20 10v4M9 16v4M15 16v4',
  '/approvals': 'M12 3.500l7 3v5c0 4.500-3 7.500-7 9-4-1.500-7-4.500-7-9v-5zM8.800 12l2.200 2.200 4.200-4.400', '/calendar': 'M4 5.500h16V20H4zM4 10h16M8 3v4M16 3v4M8 14h2M14 14h2', '/users': 'M9 11a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM3 20c0-3.500 2.500-6 6-6s6 2.500 6 6M16 4.500a3.500 3.500 0 010 6M17.500 14.500c2.200.800 3.500 2.900 3.500 5.500',
  '/audit': 'M6 3.500h9l3 3v14H6zM9 10h6M9 13.500h6M9 17h4', '/system': 'M3 12h4l2.500-6 4 12 2.500-6h5',
  '/evals': 'M6 3.500h12v17H6zM9 9l1.500 1.500L13 8M9 15h6',
  '/team': 'M12 7v5l3 2M12 3.500a8.500 8.500 0 100 17 8.500 8.500 0 000-17',
  '/assistant': 'M4 5h16v11H11l-4 4v-4H4z', '/settings': 'M4 8h9M17 8h3M4 16h3M11 16h9M15 6v4M9 14v4',
};
/** For a meeting: full screen, larger text and a narrow menu. It changes only how the pages look. */
function Present() {
  const [on, setOn] = useState(false), path = usePathname();
  useEffect(() => { document.documentElement.classList.toggle('present-on', on); }, [on]);
  useEffect(() => { const f = () => { if (!document.fullscreenElement) setOn(false); }; document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  const flip = () => { setOn(!on); if (on) { if (document.fullscreenElement) document.exitFullscreen(); } else document.documentElement.requestFullscreen?.().catch(() => {}); };
  return <>{on && path === '/overview' && <Steps />}<button className={on ? 'present' : 'present icon-btn'} style={{ gap: 9 }} aria-pressed={on} title={on ? undefined : 'Present'} onClick={flip}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={on ? 'M6 6l12 12M18 6L6 18' : 'M3 5h18v11H3zM12 16v4M8 20h8'} /></svg><span className={on ? '' : 'sr'}>{on ? 'Stop presenting' : 'Present'}</span></button></>;
}
/** While presenting the overview, the arrow keys show one part at a time and dim the rest. */
function Steps() {
  const [at, setAt] = useState(-1), [n, setN] = useState(0);
  useEffect(() => { setN(document.querySelectorAll('main > *').length); }, []);
  useEffect(() => {
    const parts = document.querySelectorAll('main > *'), root = document.documentElement;
    root.classList.toggle('spot-on', at >= 0);
    parts.forEach((x, i) => x.classList.toggle('spot', i === at));
    if (at >= 0) parts[at]?.scrollIntoView({ block: at === 0 ? 'end' : 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
    return () => { root.classList.remove('spot-on'); parts.forEach((x) => x.classList.remove('spot')); };
  }, [at]);
  const move = (d: number) => setAt((x) => Math.min(Math.max(x + d, -1), n - 1));
  useEffect(() => { const f = (e: KeyboardEvent) => { if (document.querySelector('dialog[open]')) return; if (e.key === 'ArrowRight') { e.preventDefault(); move(1); } if (e.key === 'ArrowLeft') { e.preventDefault(); move(-1); } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f); });
  return createPortal(<div className="steps" role="group" aria-label="Presentation steps"><button onClick={() => move(-1)} disabled={at < 0}>Back</button><span role="status">{at < 0 ? 'All' : `${at + 1} of ${n}`}</span><button onClick={() => move(1)} disabled={at === n - 1}>Next</button></div>, document.body);
}
/** Asks every 5 seconds for new emails. A finished one is announced on whatever page is open. */
function useMail(on: boolean) {
  const [unread, setUnread] = useState(0), [news, setNews] = useState<any>(null), last = useRef<string | null>(null);
  useEffect(() => {
    if (!on) return;
    const look = async () => {
      if (document.hidden) return;
      const x = await fetch('/api/inbox/summary').then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!x) return;
      setUnread(x.unread);
      // Only an email that is newer than the last one is news. The first answer after loading a page is not.
      const at = x.latest?.at ?? '';
      if (last.current !== null && at > last.current) setNews(x.latest);
      if (last.current === null || at > last.current) last.current = at;
    };
    look(); const i = setInterval(look, 5000); addEventListener('mail-opened', look);
    return () => { clearInterval(i); removeEventListener('mail-opened', look); };
  }, [on]);
  useEffect(() => { if (!news) return; const t = setTimeout(() => setNews(null), 12_000); return () => clearTimeout(t); }, [news]);
  return { unread, news, close: () => setNews(null) };
}
/** The number of open problems, for administrators. */
function useProblems(on: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => { if (!on) return; const look = () => { if (!document.hidden) fetch('/api/system/summary').then((r) => (r.ok ? r.json() : null)).then((x) => x && setN(x.problems)).catch(() => {}); }; look(); const i = setInterval(look, 30_000); addEventListener('problems', look); return () => { clearInterval(i); removeEventListener('problems', look); }; }, [on]);
  return n;
}
const Icon = ({ d }: { d: string }) => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={d} /></svg>;
/** Remembers a choice about the look in this browser, so the page is right from the first moment. */
const remember = (k: string, v: string) => { document.documentElement.dataset[k] = v; document.cookie = `${k}=${v}; path=/; max-age=31536000; samesite=lax`; };
function Theme() {
  const [dark, setDark] = useState(true);
  useEffect(() => setDark(document.documentElement.dataset.theme !== 'light'), []);
  const label = dark ? 'Use light colours' : 'Use dark colours';
  return <button className="icon-btn" title={label} aria-label={label} onClick={() => { remember('theme', dark ? 'light' : 'dark'); setDark(!dark); }}><Icon d={dark ? 'M12 7.500a4.500 4.500 0 100 9 4.500 4.500 0 000-9M12 2.500v1.500M12 20v1.500M2.500 12H4M20 12h1.500M5.300 5.300l1 1M17.700 17.700l1 1M5.300 18.700l1-1M17.700 6.300l1-1' : 'M20 14.500A8 8 0 119.500 4 6.500 6.500 0 0020 14.500z'} /></button>;
}
/** The frame of every page: menu on the left, search and personal controls on top. */
export function Frame({ name, role, admin, inbox, budget, children }: { name: string; role: string; admin: boolean; inbox: boolean; budget: 'near' | 'over' | null; children: React.ReactNode }) {
  const { unread, news, close } = useMail(inbox), problems = useProblems(admin), path = usePathname(), me = useRef<HTMLDetailsElement>(null);
  const groups: [string, [string, string][]][] = [['', [['/', 'Home'], ...(inbox ? [['/inbox', 'Inbox'] as [string, string]] : []), ['/register', 'Tenders'], ['/assistant', 'Ask AI']]], ['Decide', [['/approvals', 'Approvals'], ['/overview', 'Overview']]], ['Plan', [['/calendar', 'Calendar'], ['/team', 'Reminders']]],
    ['AI', [['/agents', 'Agents'], ...(admin ? [['/evals', 'Evals and prompts'] as [string, string]] : [])]], ...(admin ? [['Admin', [['/users', 'Users'], ['/audit', 'Audit log'], ['/system', 'System health'], ['/settings', 'Settings']]] as [string, [string, string][]]] : [])];
  useEffect(() => { const f = (e: Event) => { if (me.current?.open && !me.current.contains(e.target as globalThis.Node)) me.current.open = false; }; addEventListener('pointerdown', f); return () => removeEventListener('pointerdown', f); }, []);
  const count = unread > 0 && <b className="count" aria-label={`${unread} not opened`}>{unread > 99 ? '99+' : unread}</b>;
  const item = ([h, l]: string[]) => <Link key={h} href={h} title={l} aria-current={path === h || (h === '/register' && path.startsWith('/tenders/')) ? 'page' : undefined}><Icon d={ICON[h]} /><span>{l}</span>{h === '/inbox' && count}{h === '/system' && problems > 0 && <b className="count alarm" aria-label={`${problems} open problem${problems === 1 ? '' : 's'}`}>{problems}</b>}</Link>;
  return <div className="shell">
    <div role="status" className="toast-area">{news && path !== '/inbox' && <div className="toast"><div><strong>{news.review ? 'An email needs your help' : news.count > 1 ? `${news.count} tenders in a new email` : 'New tender email'}</strong><div>{news.subject}</div>{news.advice && <div className="small">AI advice: {news.advice}</div>}</div><Link className="btn" href={`/inbox?mail=${news.id}`} onClick={close}>Open</Link><button className="link" onClick={close}>Close</button></div>}</div>
    <aside className="side"><div className="side-head"><div className="brand">Tender Buddy 2.7</div><button className="icon-btn fold" title="Make the menu narrow or wide" aria-label="Make the menu narrow or wide" onClick={() => remember('rail', document.documentElement.dataset.rail === 'on' ? 'off' : 'on')}><Icon d="M4 5h16v14H4zM9.500 5v14" /></button></div>
      <nav className="menu" aria-label="Main">{groups.map(([name, items]) => <Fragment key={name}>{name && <h2>{name}</h2>}{items.map(item)}</Fragment>)}</nav></aside>
    <div className="body"><header className="top"><Quick pages={groups.flatMap(([, items]) => items)} /><span className="gap" />
      {inbox && <Link className="icon-btn" href="/inbox" aria-label={unread ? `Inbox, ${unread} not opened` : 'Inbox'}><Icon d="M6 10a6 6 0 0112 0c0 5 2 6.500 2 6.500H4S6 15 6 10zM10 19.500a2.200 2.200 0 004 0" />{count}</Link>}<Theme /><Present />
      <details className="me" ref={me}><summary><span className="face" aria-hidden="true">{name.split(' ').map((x) => x[0]).join('').slice(0, 2)}</span><span>{name}</span></summary><div><div><strong>{name}</strong><div className="soft small">{role}</div></div><Link href="/password">Change password</Link><button onClick={() => send('/api/logout').finally(() => { location.href = '/login'; })}>Sign out</button></div></details></header>
      <main>{budget === 'over' && <p className="note warn wide-note">The AI budget for this month is used up. New files and assessments wait, and nothing is lost.{admin && <> <Link href="/system">Raise it under System health</Link></>}</p>}{budget === 'near' && admin && <p className="note wide-note">More than 80% of this month&apos;s AI budget is used. <Link href="/system">Open System health</Link></p>}{children}</main></div>
  </div>;
}
