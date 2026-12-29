'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePages } from './pager';
import { Fail, send } from './ui';
const STATUS: Record<string, [string, string]> = { queued: ['Waiting to send', 'warn'], sending: ['Sending', 'info'], sent: ['Sent', 'good'], failed: ['Not sent', 'bad'] };
const day = (d: string) => new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d));
const when = (d: string) => new Date(d).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function Team({ initial, canCheck }: { initial: any; canCheck: boolean }) {
  const [d, setD] = useState(initial), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [said, setSaid] = useState('');
  const load = () => send('/api/reminders', undefined, 'GET').then(setD, () => {});
  useEffect(() => { const i = setInterval(() => { if (!document.hidden) load(); }, 10_000); return () => clearInterval(i); }, []);
  const act = async (f: () => Promise<any>) => { setBusy(true); setErr(''); setSaid(''); try { const r = await f(); await load(); return r ?? true; } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };
  const { shown, pager } = usePages(d.reminders as any[], { size: 8, noun: 'reminders', label: (r) => when(r.created_at) });
  const people = d.manage ? d.users : d.users.filter((u: any) => u.id === d.me), me = d.users.find((u: any) => u.id === d.me);
  return <><h1>Reminders and cover</h1><Fail text={err} />
    <div className="two"><section className="card"><div><h2>Who is away</h2><p className="soft">The stand-in can decide only on these days. Every decision shows both names.</p></div>
      {d.absences.length ? <ul className="list">{d.absences.map((a: any) => <li key={a.id} className="row between"><div><strong>{a.stand_in} decides for {a.name}</strong><div className="small soft">{day(a.from_date)} to {day(a.to_date)}</div></div><div className="row"><span className={`tag ${a.from_date <= d.today ? 'good' : ''}`}>{a.from_date <= d.today ? 'Now' : 'Planned'}</span>{(d.manage || a.user_id === d.me) && <button disabled={busy} aria-label={`End the cover for ${a.name}`} onClick={() => act(() => send(`/api/cover/${a.id}`))}>End now</button>}</div></li>)}</ul> : <p>Nobody is away.</p>}</section>
      <section className="card"><h2>{d.manage ? 'Set a stand-in' : 'I will be away'}</h2>{d.manage || me?.decides ? <form className="form" onSubmit={(e) => { e.preventDefault(); const el = e.currentTarget, f = Object.fromEntries(new FormData(el)); act(() => send('/api/cover', { ...f, userId: f.userId ?? d.me })).then((ok) => { if (ok) el.reset(); }); }}>
        {d.manage && <label className="wide">Who is away<select name="userId" required defaultValue="">{<option value="" disabled>Choose…</option>}{people.filter((u: any) => u.decides).map((u: any) => <option key={u.id} value={u.id}>{u.name}, {u.role}</option>)}</select></label>}
        <label className="wide">Stand-in<select name="standInId" required defaultValue=""><option value="" disabled>Choose…</option>{d.users.filter((u: any) => d.manage || u.id !== d.me).map((u: any) => <option key={u.id} value={u.id}>{u.name}, {u.role}</option>)}</select></label>
        <label>First day<input name="from" type="date" required min={d.today} /></label><label>Last day<input name="to" type="date" required min={d.today} /></label><div className="wide"><button className="main" disabled={busy}>Save</button></div></form> : <p className="soft">Your role makes no Pursue or Go / No-Go decision, so you need no stand-in.</p>}</section></div>
    <section className="card"><div className="row between"><div><h2>Reminders</h2><p className="soft">{d.rules.enabled ? `After ${d.rules.firstHours} and ${d.rules.secondHours} hours without a decision, and ${d.rules.closingDays} days and 1 day before closing.` : 'Reminders are turned off in Settings.'}</p></div>{canCheck && d.rules.enabled && <button disabled={busy} onClick={() => act(() => send('/api/reminders')).then((r) => r && setSaid(r.sent ? `${r.sent} sent.` : 'Nothing new to send.'))}>Check now</button>}</div>
      <p className="small soft" role="status">{said || (d.channel.simulated ? 'Simulated Teams channel. Nothing leaves this app.' : 'Sent to your Microsoft Teams channel.')}</p>
      {d.reminders.length ? <>{pager}<ul className="list">{shown.map((r: any) => <li key={r.id} className="row between"><div style={{ flex: '1 1 280px' }}><Link href={`/tenders/${r.tender_id}`}>{r.title}</Link><div>{r.text}</div><div className="small soft">For: {r.people}. {when(r.sent_at ?? r.created_at)}</div>{r.error && r.status !== 'sent' && <div className="small">{r.error}</div>}</div><span className={`tag ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}{r.status === 'sent' && r.channel?.startsWith('Simulated') ? ' (simulated)' : ''}</span></li>)}</ul></> : <p>No reminder has been needed yet.</p>}</section></>;
}
