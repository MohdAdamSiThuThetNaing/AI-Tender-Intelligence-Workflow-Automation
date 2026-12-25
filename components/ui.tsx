'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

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
  '/': 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4', '/register': 'M4 5h16v14H4zM4 10h16M4 14.500h16M10 10v9',
  '/assistant': 'M4 5h16v11H11l-4 4v-4H4z', '/settings': 'M4 8h9M17 8h3M4 16h3M11 16h9M15 6v4M9 14v4',
};
export function Nav({ name, role, admin }: { name: string; role: string; admin: boolean }) {
  const path = usePathname();
  const items = [['/', 'Today'], ['/register', 'Register'], ['/assistant', 'Assistant'], ...(admin ? [['/settings', 'Settings']] : [])];
  return <header className="side">
    <div className="brand">AI Tender Intelligent Workflow Automation</div>
    <nav className="menu" aria-label="Main">{items.map(([h, l]) => <Link key={h} href={h} aria-current={path === h ? 'page' : undefined}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={ICON[h]} /></svg>{l}</Link>)}</nav>
    <div className="who"><div><strong>{name}</strong><div className="soft">{role}</div></div><button onClick={() => send('/api/logout').finally(() => { location.href = '/login'; })}>Sign out</button></div>
  </header>;
}
