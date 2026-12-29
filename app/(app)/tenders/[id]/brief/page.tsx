import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PrintButton } from '@/components/print';
import { decisionBrief } from '@/lib/brief';
import { AppError } from '@/lib/errors';
import { plain } from '@/lib/label';
import { requireUser } from '@/lib/session';
import { getSettings } from '@/lib/settings';
import { recTone } from '@/lib/tone';

const WORD: Record<string, string> = { pursue: 'Pursue', decline: 'Decline', more_info: 'More information needed', go: 'Go', no_go: 'No-Go', hold: 'Hold' };
const List = ({ x, none }: { x: { shown: string[]; more: number }; none: string }) => x.shown.length ? <ul>{x.shown.map((s, i) => <li key={i}>{s}</li>)}{x.more > 0 && <li>And {x.more} more in the app</li>}</ul> : <p>{none}</p>;
export async function generateMetadata() { return { title: 'Decision brief' }; }
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser(), s = await getSettings();
  const b = await decisionBrief(u, (await params).id).catch((e) => { if (e instanceof AppError && e.status === 404) notFound(); throw e; });
  const tz = s.general.defaultTimezone, day = (d: Date) => new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium', timeZone: tz }).format(new Date(d)), money = (n: number) => `${b.bid.currency} ${Math.round(n).toLocaleString('en-AU')}`;
  return <>
    <div className="row between no-print"><Link href={`/tenders/${b.t.id}`}>Back to the tender</Link><PrintButton name={`${b.t.code} decision brief`} /></div>
    <article className="brief">
      <header><div><p className="b-small">Decision brief. {b.t.code}{b.t.confidential && '. Confidential'}</p><h1 className={b.t.title.length > 70 ? 'long' : ''}>{b.t.title}</h1><p>{[b.t.client ?? 'Client not stated', b.t.reference, b.t.location].filter(Boolean).join(', ')}</p></div>
        {b.assessment && <div className="b-score"><strong>{b.assessment.score ?? '–'}</strong><span className={`tag ${recTone(b.assessment.advice)}`}>{b.assessment.advice}</span><span className="b-small">{/no AI/.test(b.assessment.provider) ? 'Advice, made without AI' : 'AI advice'}</span></div>}</header>
      {b.ask && <p className="b-ask">{b.ask}</p>}
      {b.warnings.length > 0 && <p className="b-warn">{b.warnings.join(' ')}</p>}
      <dl><div><dt>Closing</dt><dd>{b.closing}{b.days !== null && <span className="b-small">{b.days < 0 ? 'Closing date passed' : `${b.days} day${b.days === 1 ? '' : 's'} left`}</span>}</dd></div>
        <div><dt>Mandatory requirements</dt><dd>{b.must.met} of {b.must.all} met<span className="b-small">{b.must.failed} not met, {b.must.open} to check</span></dd></div>
        <div><dt>Cost to bid</dt><dd>{b.bid.cost !== null ? money(b.bid.cost) : b.bid.hours !== null ? `${b.bid.hours} hours` : 'Not estimated'}{b.bid.share !== null && <span className="b-small">{(b.bid.share * 100).toFixed(1)}% of the contract value</span>}</dd></div>
        <div><dt>Contract value</dt><dd>{b.bid.value !== null ? money(b.bid.value) : 'Not entered'}</dd></div></dl>
      {b.t.scope && <section><h2>The work</h2><p>{b.t.scope}</p></section>}
      <div className="b-two"><section><h2>For us</h2><List x={b.good} none="No criterion was judged as a clear strength." /></section><section><h2>Against us</h2><List x={b.against} none="No gap or risk was found." /></section></div>
      <div className="b-two"><section><h2>Not known yet</h2><List x={b.unknown} none="Nothing important is missing." /></section>
        {b.path && <section><h2>Path to Go</h2>{b.path.state === 'go' ? <p>The advice is already Go.</p> : b.path.state === 'late' ? <p>The closing date has passed.</p> : <>{b.path.steps.length > 0 && <ul>{b.path.steps.map((x) => <li key={x.id}>{x.title}: {x.from} to {x.to}</li>)}{b.path.more > 0 && <li>And {b.path.more} more in the app</li>}</ul>}<p className="b-small">{b.path.state === 'open' ? `Together these would give ${b.path.then!.score} and Go.` : 'Go is not in reach with these changes.'}</p></>}</section>}</div>
      {b.decisions.length > 0 && <section><h2>Decided so far</h2><ul>{b.decisions.map((x) => <li key={x.kind}>{x.kind === 'formal' ? 'Go / No-Go' : 'Pursuit'}: {WORD[x.decision] ?? x.decision}, by {x.person}{x.instead && ` for ${x.instead}`}, {day(x.at)}{x.comments && `. ${x.comments}`}</li>)}</ul></section>}
      <footer>Made by {u.name} on {day(new Date())}. {b.assessment && `Assessed on ${day(b.assessment.at)} by ${plain(b.assessment.provider)}. `}{b.source && `Closing date from ${b.source}. `}The score is advice. A person makes the decision.</footer>
    </article></>;
}
