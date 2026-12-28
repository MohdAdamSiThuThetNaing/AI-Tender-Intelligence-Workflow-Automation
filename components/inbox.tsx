'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { CATEGORIES } from '@/lib/ai/types';
import { plain } from '@/lib/label';
import { fmtClosing } from '@/lib/text';
import { recTone } from '@/lib/tone';
import { usePages } from './pager';
import { Settle } from './today';
import { Fail, send } from './ui';

const clock = (d: string) => new Date(d).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
const short = (d: string) => { const x = new Date(d); return x.toDateString() === new Date().toDateString() ? x.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }) : x.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }); };
const ago = (d: string) => { const s = Math.max(0, Math.round((Date.now() - +new Date(d)) / 1000)); return s < 60 ? `${s} second${s === 1 ? '' : 's'} ago` : `${Math.round(s / 60)} min ago`; };
const NEXT: Record<string, string> = { identified: 'The assessment is running.', pursuit: 'Next: the Portfolio Leader decides to pursue or decline.', administration: 'Next: the Tender Coordinator prepares the Go / No-Go review.', go_no_go: 'Next: the Executive decides Go or No-Go.', proposal: 'Next: the team prepares the proposal.', submission: 'Next: a person submits the tender.', awaiting: 'Waiting for the client.' };

const reading = (m: any) => ['queued', 'processing'].includes(m.status);
const isTender = (m: any) => m.tenders.length > 0;
/** The short result beside each email. */
function Result({ m }: { m: any }) {
  const wait = (t: string) => <span className="tag info"><span className="spin" aria-hidden="true" />{t}</span>;
  if (m.problem) return <span className="tag bad">Not fetched</span>;
  if (reading(m)) return wait('Reading…');
  if (m.status === 'needs_review') return <span className="tag warn">Needs your help</span>;
  if (m.status === 'failed') return <span className="tag bad">Failed</span>;
  if (m.status === 'dismissed') return <span className="tag">Dismissed</span>;
  if (!isTender(m)) return <span className="tag">No tender</span>;
  if (m.tenders.some((t: any) => t.assessing)) return wait('Assessing…');
  if (m.tenders.length > 1) return <span className="tag info">{m.tenders.length} tenders</span>;
  const t = m.tenders[0];
  return t.recommendation ? <span className={`tag ${recTone(t.recommendation)}`}>{t.recommendation}</span> : <span className="tag bad">Not assessed</span>;
}

export function MailInbox({ initial, tenders, first }: { initial: any; tenders: any[]; first?: string }) {
  const [d, setD] = useState(initial), [id, setId] = useState<string | null>(first ?? null), [show, setShow] = useState('All'), [err, setErr] = useState(''), [busy, setBusy] = useState('');
  const load = useCallback(() => send('/api/inbox', undefined, 'GET').then(setD, () => {}), []);
  useEffect(() => { const i = setInterval(() => { if (!document.hidden) load(); }, 2500); return () => clearInterval(i); }, [load]);
  const { box } = d, all: any[] = d.mails;
  const GROUPS: [string, (m: any) => boolean][] = [['All', () => true], ['Tenders', isTender], ['Needs help', (m) => ['needs_review', 'failed'].includes(m.status) || !!m.problem], ['Other', (m) => !isTender(m) && ['done', 'dismissed'].includes(m.status)]];
  const list = all.filter(GROUPS.find(([k]) => k === show)![1]), open = all.find((m) => m.id === id);
  const { shown, pager } = usePages(list, { size: 10, noun: 'emails', label: (m) => short(m.received_at), focus: first ? (m) => m.id === first : undefined, reset: show });
  const run = async (name: string, f: () => Promise<unknown>) => { setBusy(name); setErr(''); try { await f(); } catch (e: any) { setErr(e.message); } finally { await load(); setBusy(''); } };
  const pick = (m: any) => { setId(m.id); if (!m.opened_at) send(`/api/inbox/${m.id}`).then(() => { load(); dispatchEvent(new Event('mail-opened')); }, () => {}); };
  useEffect(() => { const m = first && initial.mails.find((x: any) => x.id === first); if (m) pick(m); /* only for a link to one email */ }, []); // eslint-disable-line
  const test = (kind: string) => run(kind, () => send('/api/inbox/test', { kind }));

  return <>
    <div className="row between"><h1>Inbox</h1><button disabled={!!busy || box.missing.length > 0 || box.paused} onClick={() => run('check', () => send('/api/inbox'))}>{busy === 'check' ? 'Checking…' : 'Check now'}</button></div>
    <section className={`watch ${box.error || box.missing.length || box.paused ? 'off' : ''}`}><i aria-hidden="true" />
      <div suppressHydrationWarning>{box.missing.length ? <><strong>The mailbox is not connected.</strong> Add {box.missing.join(', ')} to .env.local and restart the app.</>
        : box.paused ? <><strong>The Tender Watcher is paused.</strong> New email waits until an administrator turns it on under <Link href="/agents">Agents</Link>.</>
        : box.error ? <><strong>The mailbox cannot be read now.</strong> {box.error} The watcher tries again by itself.</>
        : <><strong>Watching {box.address}</strong> {box.lastOk ? `Checked ${ago(box.lastOk)}.` : 'The first check starts now.'}</>}
        <div className="small soft">{box.simulated ? 'Simulated mailbox. No real email account is connected' : box.name}. Emails are read by: {plain(box.readBy)}.</div></div>
      {box.simulated && <div className="row test"><span className="small soft">Send a test email:</span>{[['tender', 'Tender'], ['digest', 'Two tenders'], ['addendum', 'Addendum'], ['other', 'Not a tender']].map(([k, l]) => <button key={k} disabled={!!busy || box.paused} onClick={() => test(k)}>{l}</button>)}</div>}</section>
    <Fail text={err} />
    <div className={`mail ${open ? 'reading' : ''}`}>
      <section className="card mail-list"><div className="tabs" role="group" aria-label="Show">{GROUPS.map(([k, f]) => <button key={k} aria-pressed={show === k} onClick={() => setShow(k)}>{k}<span className="small soft" style={{ marginLeft: 6 }}>{all.filter(f).length}</span></button>)}</div>
        {pager}{list.length ? <ul>{shown.map((m) => <li key={m.id}><button className={`mail-row ${m.opened_at ? '' : 'new'}`} aria-current={m.id === id || undefined} onClick={() => pick(m)}>
          <span className="who-from">{m.sender_name || m.sender_email || 'Unknown sender'}{!m.opened_at && <span className="sr"> (not opened)</span>}</span><span className="small soft" suppressHydrationWarning>{short(m.received_at)}</span><span className="subject">{m.subject}</span><Result m={m} /></button></li>)}</ul>
          : <p className="soft">{all.length ? 'No email in this group.' : 'No email has arrived since the watcher started.'}</p>}</section>
      {open ? <Detail key={open.id} m={open} tenders={tenders} reload={load} back={() => setId(null)} /> : <section className="card mail-none"><p className="soft">{all.length ? 'Choose an email to see what the watcher found.' : 'New emails appear here by themselves. Tenders are read, registered and assessed.'}</p></section>}
    </div>
  </>;
}

function Detail({ m, tenders, reload, back }: { m: any; tenders: any[]; reload: () => Promise<unknown>; back: () => void }) {
  const [body, setBody] = useState<any>(null), [err, setErr] = useState('');
  useEffect(() => { send(`/api/inbox/${m.id}`, undefined, 'GET').then(setBody, (e) => setErr(e.message)); }, [m.id]);
  const settle = (id: string, a: object) => send(`/api/intake/${id}`, a).then(() => { setErr(''); reload(); }, (e) => setErr(e.message));
  const read = !!m.status && !reading(m) && m.status !== 'failed', t = m.tenders, assessed = t.length > 0 && t.every((x: any) => x.recommendation && !x.assessing);
  const last = assessed ? t.map((x: any) => x.assessed_at).sort().at(-1) : null;
  // The advice may be older than the email, for example for a repeated tender.
  const steps: [string, boolean, string][] = [['Received', true, clock(m.received_at)], ['Read', read, read ? `${clock(m.read_at)}` : m.problem ? 'Not possible' : m.status === 'failed' ? 'Failed' : 'Now'],
    ...(read && !t.length ? [] : [['Matched', t.length > 0, t.length === 1 ? t[0].code : t.length ? `${t.length} tenders` : ''], ['Go / No-Go advice', assessed, assessed ? clock(last) : '']] as [string, boolean, string][])];
  const now = steps.findIndex(([, ok]) => !ok);
  return <article className="card mail-detail"><button className="link back" onClick={back}>Back to the list</button>
    <div className="stack" style={{ gap: 4 }}><h2>{m.subject}</h2><p className="soft">{m.sender_name} {m.sender_email && `<${m.sender_email}>`}, {new Date(m.received_at).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}</p></div>
    <ol className="trail" aria-label="What the watcher did">{steps.map(([l, ok, x], i) => <li key={l} className={ok ? 'past' : i === now ? 'now' : ''}><strong>{l}</strong><span className="small soft">{x}</span></li>)}</ol>
    <Fail text={err} />{m.problem && <p className="note bad">{m.problem}</p>}
    {read && <p>{m.category && <strong>{CATEGORIES[m.category as keyof typeof CATEGORIES]}. </strong>}{m.reason}</p>}
    {m.result?.filter((r: any) => !r.tenderId).map((r: any, i: number) => <p key={i} className="note warn">{r.note}</p>)}{m.error && <p className={`note ${m.status === 'failed' ? 'bad' : 'warn'}`}>{plain(m.error)}</p>}
    {t.map((x: any) => <section key={x.id} className="found"><div className="row between"><h3><Link href={`/tenders/${x.id}`}>{x.title}</Link></h3>{x.assessing ? <span className="tag info"><span className="spin" aria-hidden="true" />Assessing…</span> : x.recommendation && <span className={`tag big ${recTone(x.recommendation)}`}>{x.recommendation}</span>}</div>
      <p className="soft">{x.code}, {x.client ?? 'client not stated'}. Closing: {fmtClosing(x)}</p>
      {!x.assessing && x.score !== null && <div className="row" style={{ flexWrap: 'nowrap' }}><b>{x.score}</b><span className="bar wide-bar" aria-hidden="true"><span style={{ width: `${x.score}%` }} /></span></div>}
      {!x.assessing && x.explanation && <p>{x.explanation}</p>}{x.failed && <p className="note bad">The assessment failed. Open the tender to try again.</p>}
      {x.note && <p className="small soft">{x.note}</p>}<div className="row between"><span className="small">{NEXT[x.stage] ?? 'This tender is closed.'}</span><Link className="btn" href={`/tenders/${x.id}`}>Open tender</Link></div></section>)}
    {m.intake_id && <Settle i={{ ...m, id: m.intake_id, filename: m.subject }} tenders={tenders} settle={settle} />}
    <details open={!t.length}><summary>Email text</summary>{body ? <>{body.attachments.length > 0 && <p className="small" style={{ marginTop: 8 }}>Attachments: {body.attachments.map((a: any) => a.name).join(', ')}</p>}<div className="mail-text">{body.text || 'This email has no text.'}</div></> : <p className="soft">Loading…</p>}</details>
  </article>;
}
