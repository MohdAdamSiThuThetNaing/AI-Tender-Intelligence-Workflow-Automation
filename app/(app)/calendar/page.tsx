import Link from 'next/link';
import { localDay } from '@/lib/auth';
import { monthPlan, type Entry } from '@/lib/plan';
import { requireUser } from '@/lib/session';
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const utc = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', ...o });
const Item = ({ e }: { e: Entry }) => <Link className={`cal-item ${e.kind} ${e.soon ? 'soon' : ''}`} href={`/tenders/${e.id}`} title={`${e.code} ${e.title}`}>{e.time && <span className="small">{e.time}</span>}<span className="t">{e.kind === 'closing' ? 'Closes: ' : ''}{e.title}</span></Link>;
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser(), today = await localDay(), q = (await searchParams).m, m = /^20\d\d-(0[1-9]|1[0-2])$/.test(q ?? '') ? q : today.slice(0, 7);
  const [y, mo] = m.split('-').map(Number), first = new Date(Date.UTC(y, mo - 1, 1)), n = new Date(Date.UTC(y, mo, 0)).getUTCDate(), lead = (first.getUTCDay() + 6) % 7, name = utc({ month: 'long', year: 'numeric' }).format(first);
  const move = (d: number) => `/calendar?m=${new Date(Date.UTC(y, mo - 1 + d, 1)).toISOString().slice(0, 7)}`, p = await monthPlan(u, m), at = (d: number) => `${m}-${String(d).padStart(2, '0')}`;
  const cells = [...Array(lead).fill(0), ...Array.from({ length: n }, (_, i) => i + 1)], weeks = Array.from({ length: Math.ceil(cells.length / 7) }, (_, i) => Array.from({ length: 7 }, (_, k) => cells[i * 7 + k] ?? 0)), closing = p.entries.filter((e) => e.kind === 'closing').length;
  return <><div className="row between"><div className="stack"><h1>{name}</h1><p className="lede">{closing ? `${closing} tender${closing === 1 ? '' : 's'} close${closing === 1 ? 's' : ''} this month.` : 'No tender closes this month.'}{!closing && p.next && !p.next.startsWith(m) && <> <Link href={`/calendar?m=${p.next.slice(0, 7)}`}>Go to the next closing date</Link></>}</p></div>
    <div className="row"><Link className="btn" href={move(-1)} aria-label="Month before">Previous</Link><Link className="btn" href="/calendar">Today</Link><Link className="btn" href={move(1)} aria-label="Month after">Next</Link></div></div>
    {p.warnings.map((w, i) => <section key={i} className="note warn wide-note"><strong>{w.text}</strong><ul>{w.tenders.map((t) => <li key={t.id}><Link href={`/tenders/${t.id}`}>{t.code} {t.title}</Link></li>)}</ul></section>)}
    <section className="card cal-card" aria-label={name}><table className="month"><thead><tr>{DAYS.map((d) => <th key={d} scope="col"><span className="long">{d}</span><span className="abbr" aria-hidden="true">{d.slice(0, 3)}</span></th>)}</tr></thead>
      <tbody>{weeks.map((w, i) => <tr key={i}>{w.map((d, k) => { const es = d ? p.entries.filter((e) => e.day === at(d)) : []; return <td key={k} className={`${d ? '' : 'none'} ${d && at(d) === today ? 'today' : ''} ${es.length ? 'has' : ''}`} aria-current={d && at(d) === today ? 'date' : undefined}>{d > 0 && <><span className="day"><span className="only-list">{utc({ weekday: 'short' }).format(new Date(`${at(d)}T00:00Z`))} </span>{d}</span>{es.map((e, x) => <Item key={x} e={e} />)}</>}</td>; })}</tr>)}</tbody></table>
      <p className="small soft">Times are in the timezone of each tender. Red closes within 7 days. Grey is an internal deadline of a proposal.</p></section>
    <div className="row between"><p className="soft">{p.undated.length > 0 && <>No closing date yet: {p.undated.slice(0, 5).map((t, i) => <span key={t.id}>{i > 0 && ', '}<Link href={`/tenders/${t.id}`}>{t.code}</Link></span>)}{p.undated.length > 5 && ` and ${p.undated.length - 5} more`}</>}</p><a className="btn" href="/api/calendar">Download for Outlook (.ics)</a></div></>;
}
