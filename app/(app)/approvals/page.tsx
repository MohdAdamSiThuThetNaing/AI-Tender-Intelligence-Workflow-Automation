import Link from 'next/link';
import { DateBlock } from '@/components/date';
import { approvals } from '@/lib/plan';
import { requireUser } from '@/lib/session';
import { getSettings } from '@/lib/settings';
import { recTone } from '@/lib/tone';
const WORD: Record<string, [string, string]> = { pursue: ['Pursue', 'good'], decline: ['Decline', 'bad'], more_info: ['More information', 'warn'], go: ['Go', 'good'], no_go: ['No-Go', 'bad'], hold: ['Hold', 'warn'] };
type Row = Awaited<ReturnType<typeof approvals>>['mine'][number];
const Item = ({ t }: { t: Row }) => <li className="item"><DateBlock t={t} />
  <div className="stack" style={{ gap: 6 }}><div><Link className="name" href={`/tenders/${t.id}`}>{t.title}</Link><p className="soft">{t.code}. {t.client ?? 'Client not stated'}</p></div>
    <div className="row" style={{ gap: '6px 10px' }}><span className="tag info">{t.kind === 'pursuit' ? 'Pursue or decline' : 'Go or No-Go'}</span>{t.advice && <span className={`tag ${recTone(t.advice)}`}>Advice: {t.advice}{t.score !== null && `, ${t.score}`}</span>}{t.state && <span className="tag warn">{t.state}</span>}{t.notes.map((n) => <span key={n} className="tag warn">{n}</span>)}</div>
    <p className="small soft">{t.must.all ? `${t.must.met} of ${t.must.all} mandatory requirements met${t.must.failed ? `, ${t.must.failed} not met` : ''}. ` : 'No mandatory requirements known. '}{t.bid.cost !== null ? `Cost to bid: ${t.bid.currency} ${t.bid.cost.toLocaleString('en-AU')}. ` : ''}Waiting {t.waited < 1 ? 'since today' : `for ${t.waited} day${t.waited === 1 ? '' : 's'}`}.{!t.mine && ` Decides: ${t.who.join(', ') || 'nobody has this right'}.`}</p></div>
  <div className="end"><Link className={t.mine ? 'btn main-link' : 'btn'} href={`/tenders/${t.id}`}>{t.mine ? 'Decide' : 'Open'}</Link><Link className="small" href={`/tenders/${t.id}/brief`}>Decision brief</Link></div></li>;
export default async function Page() {
  const u = await requireUser(), a = await approvals(u), tz = (await getSettings()).general.defaultTimezone, day = new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium', timeZone: tz });
  return <><div className="stack"><h1>Approvals</h1><p className="lede">{a.mine.length ? `${a.mine.length} decision${a.mine.length === 1 ? '' : 's'} wait${a.mine.length === 1 ? 's' : ''} for you.` : 'Nothing waits for you.'}{a.others.length > 0 && ` ${a.others.length} wait${a.others.length === 1 ? 's' : ''} for other people.`}</p></div>
    {a.mine.length > 0 && <section className="card turn"><h2>For you</h2><ul className="list">{a.mine.map((t) => <Item key={t.id} t={t} />)}</ul></section>}
    {a.others.length > 0 && <section className="card"><h2>Waiting for other people</h2><ul className="list">{a.others.map((t) => <Item key={t.id} t={t} />)}</ul></section>}
    {!a.mine.length && !a.others.length && <section className="card"><p className="soft">No tender waits for a decision. New tenders appear here after the first assessment.</p></section>}
    <section className="card"><h2>Decided last</h2>{a.done.length ? <ul className="list">{a.done.map((d) => <li key={d.id} className="row between"><span style={{ flex: '1 1 260px' }}><Link href={`/tenders/${d.tender_id}`}>{d.title}</Link><span className="small soft" style={{ display: 'block' }}>{d.kind === 'formal' ? 'Go / No-Go' : 'Pursuit'}, by {d.person}{d.instead_of && ` for ${d.instead_of}`}, {day.format(d.created_at)}</span></span><span className={`tag ${WORD[d.decision]?.[1] ?? ''}`}>{WORD[d.decision]?.[0] ?? d.decision}</span></li>)}</ul> : <p className="soft">No decision has been made yet.</p>}</section></>;
}
