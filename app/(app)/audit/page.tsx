import Link from 'next/link';
import { can } from '@/lib/auth';
import { auditPage, detailText } from '@/lib/auditlog';
import { plain } from '@/lib/label';
import { requireUser } from '@/lib/session';
import { getSettings } from '@/lib/settings';
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser(), f = await searchParams;
  if (!(await can(u, 'settings.manage'))) return <><h1>Audit log</h1><p className="note warn">Your role cannot open this page.</p></>;
  const a = await auditPage(u, f, Math.trunc(Number(f.page)) || 1), tz = (await getSettings()).general.defaultTimezone, time = new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium', timeStyle: 'short', timeZone: tz });
  const kept = Object.entries(f).filter(([k, v]) => ['person', 'action', 'tender', 'from', 'to'].includes(k) && typeof v === 'string' && v), query = (extra: [string, string][] = []) => new URLSearchParams([...kept, ...extra] as [string, string][]).toString();
  return <><div className="row between"><div className="stack"><h1>Audit log</h1><p className="lede">Who did what, and when. Nobody can change or delete an entry.</p></div><a className="btn" href={`/api/audit?${query()}`}>Export to Excel</a></div>
    <form className="card filters audit-filters" action="/audit"><label>Tender<input name="tender" defaultValue={f.tender} placeholder="ID or title" /></label><label>Person<select name="person" defaultValue={f.person ?? ''}><option value="">Everybody</option>{a.people.map((p) => <option key={p}>{p}</option>)}</select></label><label>Action<select name="action" defaultValue={f.action ?? ''}><option value="">All</option>{a.actions.map((p) => <option key={p}>{p}</option>)}</select></label><label>From<input name="from" type="date" defaultValue={f.from} /></label><label>To<input name="to" type="date" defaultValue={f.to} /></label><button className="main">Show</button></form>
    <section className="card"><div className="row between"><p className="soft">{a.total.toLocaleString('en-AU')} entr{a.total === 1 ? 'y' : 'ies'}{kept.length > 0 && <> <Link href="/audit">Clear the filter</Link></>}</p></div>
      {a.rows.length ? <ul className="list">{a.rows.map((r) => { const d = plain(detailText(r.detail)); return <li key={r.id}><div className="row between" style={{ alignItems: 'start' }}><span style={{ flex: '1 1 300px' }}><strong>{r.action}</strong>{r.code && <span className="small" style={{ display: 'block' }}><Link href={`/tenders/${r.tender_id}`}>{r.code} {r.title}</Link></span>}</span><span className="small soft" style={{ textAlign: 'right' }}>{r.actor}<br />{time.format(r.at)}</span></div>{d && (d.length > 160 || d.includes('\n') ? <details className="small"><summary>Details</summary><pre className="audit-detail">{d}</pre></details> : <p className="small soft" style={{ overflowWrap: 'anywhere' }}>{d}</p>)}</li>; })}</ul> : <p className="soft">No entry fits this filter.</p>}
      {a.count > 1 && <nav className="row" aria-label="Pages of the audit log">{a.at > 0 && <Link className="btn" href={`/audit?${query([['page', String(a.at)]])}`}>Newer</Link>}<span className="soft">Page {a.at + 1} of {a.count}</span>{a.at + 1 < a.count && <Link className="btn" href={`/audit?${query([['page', String(a.at + 2)]])}`}>Older</Link>}</nav>}</section></>;
}
