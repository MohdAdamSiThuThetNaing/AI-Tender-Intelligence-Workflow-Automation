import Link from 'next/link';
import { overview } from '@/lib/overview';
import { requireUser } from '@/lib/session';
import { recTone } from '@/lib/tone';
import { STAGES, type Stage } from '@/lib/workflow';

const DEC: Record<string, string> = { pursue: 'Pursue', decline: 'Decline', more_info: 'More information', go: 'Go', no_go: 'No-Go', hold: 'Hold' };
const FLOW: Stage[] = ['identified', 'pursuit', 'administration', 'go_no_go', 'proposal', 'submission', 'awaiting'];
const DAY = 86_400_000;
const n = (x: number, one: string) => `${x} ${one}${x === 1 ? '' : 's'}`;
const left = (d: number) => (d < 1 ? 'Less than a day' : `${n(Math.floor(d), 'day')} left`);
const day = (d: Date | string | number, tz = 'UTC') => new Intl.DateTimeFormat('en-AU', { timeZone: tz, day: 'numeric', month: 'short' }).format(new Date(d));

export default async function Page() {
  const o = await overview(await requireUser());
  const rows = o.ahead.slice(0, 10), now = Date.now();
  // The scale always starts today. It is at least four weeks long and ends a little after the last closing date.
  const span = Math.max(28, ...rows.map((t) => t.days * 1.04)), step = Math.ceil(span / 6 / 7) * 7;
  const ticks = Array.from({ length: Math.floor(span / step) + 1 }, (_, i) => i * step);
  const most = Math.max(1, ...FLOW.map(o.count)), won = o.count('won'), lost = o.count('lost');
  const soon = o.ahead.filter((t) => t.days < 7).length;
  const more = [o.ahead.length > rows.length && `${o.ahead.length - rows.length} more close later`, o.undated && `${o.undated} without a closing date`, o.passed && `${o.passed} past the closing date`].filter(Boolean).join(', ');
  return <>
    <div className="stack"><h1>{n(o.open.length, 'open tender')}, {o.waiting} waiting for a decision</h1>
      <p className="lede">{soon ? `${n(soon, 'tender')} close${soon === 1 ? 's' : ''} within 7 days.` : 'No tender closes within 7 days.'}</p></div>

    <section className="horizon"><h2>Closing dates ahead</h2>
      {rows.length ? <div className="hz"><div className="hz-grid" aria-hidden="true">{ticks.map((d) => <i key={d} style={{ left: `${(d / span) * 100}%` }} />)}{ticks.map((d) => <span key={d} style={{ left: `${(d / span) * 100}%` }}>{d ? day(now + d * DAY) : 'Today'}</span>)}</div>
        {rows.map((t) => <Link key={t.id} href={`/tenders/${t.id}`} className={`hz-row ${t.days < 7 ? 'soon' : ''}`}><span><strong>{t.title}</strong><span className="small soft">{STAGES[t.stage as Stage]}</span></span>
          <span className="hz-track" aria-hidden="true"><span className="hz-bar" style={{ width: `${(t.days / span) * 100}%` }} /></span><span className="hz-end"><b>{day(t.closing_at, t.timezone || 'UTC')}</b><span className="small soft">{left(t.days)}</span></span></Link>)}</div> : <p>No open tender has a closing date ahead.</p>}
      {more && <p className="small soft">Not shown: {more}.</p>}</section>

    <div className="two">
      <section className="card"><h2>Open tenders by stage</h2>
        <ul className="pipe">{FLOW.map((s) => <li key={s}><Link href={`/register?stage=${s}`} className={o.count(s) ? '' : 'zero'}><span>{STAGES[s]}</span><i aria-hidden="true" style={o.count(s) ? { width: `${(o.count(s) / most) * 100}%` } : undefined} /><b>{o.count(s)}</b></Link></li>)}</ul></section>
      <div className="stack" style={{ gap: 20 }}>
        <section className="card"><h2>AI advice on open tenders</h2><dl className="tally">{['Go', 'Hold', 'No-Go'].map((r) => <div key={r}><dt><span className={`tag ${recTone(r)}`}>{r}</span></dt><dd>{o.open.filter((t) => t.recommendation === r).length}</dd></div>)}</dl><p className="small soft">Hold means that a person must check something before a Go.</p></section>
        <section className="card"><h2>Closed tenders</h2><dl className="tally">{(['won', 'lost', 'declined', 'withdrawn'] as Stage[]).map((s) => <div key={s}><dt>{STAGES[s]}</dt><dd>{o.count(s)}</dd></div>)}</dl>{won + lost > 0 && <p className="small soft">Clients decided {n(won + lost, 'tender')}. We won {won}.</p>}</section>
        {o.bids.estimated > 0 && <section className="card"><h2>Cost of the open bids</h2><p className="cost">{o.bids.cost === null ? `${o.bids.hours} h` : `${o.bids.currency} ${Math.round(o.bids.cost).toLocaleString('en-AU')}`}</p><p className="small soft">{o.bids.hours} hours, estimated for {o.bids.estimated} of {o.bids.all} tenders.</p></section>}
      </div>
    </div>

    <section className="card"><div><h2>AI advised, people decided</h2><p className="soft">The latest decisions, beside the advice the person had at that time.</p></div>
      {o.decisions.length ? <div className="scroll" tabIndex={0} aria-label="Latest decisions"><table><thead><tr>{['Tender', 'AI advice', 'Decision', 'Decided by', 'Date'].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{o.decisions.map((d) => <tr key={d.id}><td style={{ minWidth: 200 }}><Link href={`/tenders/${d.tender_id}`}>{d.title}</Link>{d.comments && <div className="small soft">{d.comments}</div>}</td>
        <td className="num">{d.recommendation ? <span className={`tag ${recTone(d.recommendation)}`}>{d.recommendation}{d.score !== null && ` ${d.score}`}</span> : '–'}</td><td><strong>{DEC[d.decision]}</strong><div className="small soft">{d.kind === 'formal' ? 'Formal decision' : 'Pursuit decision'}</div></td><td>{d.person}{d.instead_of && ` for ${d.instead_of}`}</td><td className="num">{day(d.created_at)}</td></tr>)}</tbody></table></div> : <p>No decision has been made yet.</p>}</section>
  </>;
}
