import Link from 'next/link';
import { AutoRefresh, ImportRegister } from '@/components/register';
import { Pager } from '@/components/pager';
import { range } from '@/lib/label';
import { recTone } from '@/lib/tone';
import { can } from '@/lib/auth';
import { q } from '@/lib/db';
import { listTenders } from '@/lib/register';
import { requireUser } from '@/lib/session';
import { fmtClosing } from '@/lib/text';
import { STAGES, type Stage } from '@/lib/workflow';

const D: Record<string, string> = { pursue: 'Pursue', decline: 'Decline', more_info: 'More information', go: 'Go', no_go: 'No-Go', hold: 'Hold' };
const SIZE = 10;
const short = (d: Date | null, tz?: string | null) => (d ? new Intl.DateTimeFormat('en-AU', { timeZone: tz || 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(d) : 'no date');
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser(), f = await searchParams;
  const all = await listTenders(u, f);
  const count = Math.max(1, Math.ceil(all.length / SIZE)), at = Math.min(Math.max(Math.trunc(Number(f.page) || 1), 1), count) - 1;
  const rows = all.slice(at * SIZE, (at + 1) * SIZE);
  // A page is named after the column that the list is sorted by.
  const name = (t: any): string => (f.sort === 'newest' ? short(t.created_at) : f.sort === 'score' ? `score ${t.score ?? 'not given'}` : f.sort === 'client' ? t.client ?? 'no client' : short(t.closing_at, t.timezone));
  const urgent = (t: any) => !['awaiting', 'won', 'lost', 'withdrawn', 'declined'].includes(t.stage) && t.closing_at && +t.closing_at > Date.now() && +t.closing_at - Date.now() < 7 * 86_400_000;
  const pages = Array.from({ length: count }, (_, i) => { const p = all.slice(i * SIZE, (i + 1) * SIZE); return { label: p.length ? range(name(p[0]), name(p[p.length - 1])) : '', flag: p.some(urgent) }; });
  const hrefs = pages.map((_, i) => `/register?${new URLSearchParams([...Object.entries(f).filter(([k, v]) => k !== 'page' && typeof v === 'string' && v), ...(i ? [['page', String(i + 1)]] : [])])}`);
  // The newest assessment job of each tender tells whether its advice is still being prepared.
  const jobs = new Map((await q(`select distinct on (payload->>'id') payload->>'id' as id, status from jobs where type = 'assess' and payload->>'id' = any($1) order by payload->>'id', id desc`, [rows.map((t) => t.id)])).map((j) => [j.id, j.status]));
  const assessing = (id: string) => ['queued', 'running'].includes(jobs.get(id));
  const running = rows.filter((t) => assessing(t.id)).length;
  return <>
    <div className="row between"><h1>Tenders</h1><div className="row"><a className="btn" href="/api/calendar">Add dates to calendar</a><a className="btn" href="/api/register/export">Export to Excel</a>{(await can(u, 'register.sync')) && <ImportRegister />}</div></div>
    <form className="filters card">
      <label>Search<input name="search" type="search" defaultValue={f.search} placeholder="Title, client or reference" /></label>
      <label>Stage<select name="stage" defaultValue={f.stage ?? ''}><option value="">All</option><option value="open">All open</option>{Object.entries(STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Closing<select name="closing" defaultValue={f.closing ?? ''}><option value="">Any time</option><option value="7">Within 7 days</option><option value="30">Within 30 days</option></select></label>
      <label>Sort by<select name="sort" defaultValue={f.sort ?? 'closing'}><option value="closing">Closing date</option><option value="newest">Newest</option><option value="score">Score</option><option value="client">Client</option></select></label>
      <button className="main" style={{ justifyContent: 'center' }}>Show</button>
    </form>
    <section className="card"><p className="soft" role="status">{count === 1 && `${all.length} tender${all.length === 1 ? '' : 's'}`}{count === 1 && running > 0 && ', '}{running > 0 && `${running} being assessed`}</p><Pager pages={pages} at={at} total={all.length} size={SIZE} noun="tenders" hrefs={hrefs} /><AutoRefresh on={running > 0} />{rows.length > 0 && <div className="scroll" tabIndex={0} aria-label="Register table"><table><thead><tr>{['ID', 'Tender', 'Closing', 'Stage', 'Score', 'Advice', 'Pursuit', 'Formal', 'Responsible', 'Updated'].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{rows.map((t) => <tr key={t.id}><td className="num">{t.code}</td><td style={{ minWidth: 190 }}><Link href={`/tenders/${t.id}`}>{t.title}</Link><div className="small soft">{[t.client, t.reference].filter(Boolean).join(', ')}</div></td><td style={{ minWidth: 104 }}>{fmtClosing(t as any)}</td>
        <td><span className="tag info">{STAGES[t.stage as Stage]}</span></td><td className="num">{t.score ?? '–'}</td><td>{assessing(t.id) ? <span className="tag info"><span className="spin" aria-hidden="true" />Assessing…</span> : jobs.get(t.id) === 'failed' ? <Link href={`/tenders/${t.id}`} className="tag bad">Failed</Link> : t.recommendation ? <span className={`tag ${recTone(t.recommendation)}`}>{t.recommendation}</span> : '–'}</td><td>{D[t.pursuit_decision] ?? '–'}</td><td>{D[t.formal_decision] ?? '–'}</td><td>{t.responsible ?? '–'}</td><td className="num">{t.updated_at.toISOString().slice(0, 10)}</td></tr>)}</tbody></table></div>}</section>
  </>;
}
