'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { AGENTS, type AgentId } from '@/lib/agents/registry';
import { usePages } from './pager';
import { Fail, send } from './ui';
const STATE: Record<string, [string, string]> = { ok: ['Working', 'good'], warn: ['Look at this', 'warn'], bad: ['Problem', 'bad'], off: ['Not live', ''] };
const usd = (n: number) => `US$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const TABS = { status: 'Status', held: 'Held-up tenders', errors: 'Errors', signin: 'Sign-in', quality: 'AI quality', history: 'History' } as const;
type Tab = keyof typeof TABS;
const when = (d: string) => new Date(d).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
/** A length of time in the largest unit that fits. */
const span = (ms: number) => { const m = Math.max(1, Math.round(ms / 60_000)); return m < 60 ? `${m} minute${m === 1 ? '' : 's'}` : m < 2880 ? `${Math.floor(m / 60)} hour${Math.floor(m / 60) === 1 ? '' : 's'}` : `${Math.floor(m / 1440)} days`; };
const ago = (d: string) => span(Date.now() - +new Date(d));

export function SystemView({ initial }: { initial: any }) {
  const [tab, setTab] = useState<Tab>('status');
  const tabs = <div className="tabs" role="tablist" aria-label="System health">{(Object.keys(TABS) as Tab[]).map((t) => <button key={t} role="tab" id={`tab-${t}`} aria-selected={tab === t} aria-controls="system-panel" onClick={() => setTab(t)}>{TABS[t]}</button>)}</div>;
  return tab === 'status' ? <Status initial={initial} tabs={tabs} /> : <><h1>System health</h1>{tabs}<View key={tab} tab={tab} /></>;
}

/** One of the lists. It is read again every 15 seconds while the page is open. */
function View({ tab }: { tab: Exclude<Tab, 'status'> }) {
  const [d, setD] = useState<any>(null), [err, setErr] = useState('');
  const load = useCallback(() => send(`/api/system?view=${tab}`, undefined, 'GET').then((x) => { setD(x); setErr(''); }, (e) => setErr(e.message)), [tab]);
  useEffect(() => { load(); const i = setInterval(() => { if (!document.hidden) load(); }, 15_000); return () => clearInterval(i); }, [load]);
  const V = { held: HeldUp, errors: Errors, signin: SignIn, quality: Quality, history: History }[tab];
  return <section className="card" id="system-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}><Fail text={err} />{d ? <V d={d} load={load} /> : !err && <p className="soft">Loading…</p>}</section>;
}
const Table = ({ label, head, children }: { label: string; head: string[]; children: React.ReactNode }) => <div className="scroll" tabIndex={0} aria-label={label}><table><thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;

function HeldUp({ d }: { d: any[] }) {
  const { shown, pager } = usePages(d, { size: 10, noun: 'points', label: (r) => r.what.split(' ')[0] });
  return <><div><h2>What keeps tenders from moving on</h2><p className="soft">Urgent points first, then the ones that have waited longest.</p></div>{pager}
    {d.length ? <Table label="Held-up tenders" head={['Tender or file', 'What is in the way', 'Who can solve it', 'For']}>{shown.map((r: any) => <tr key={r.key}><td style={{ minWidth: 200 }}>{r.tenderId ? <Link href={`/tenders/${r.tenderId}`}>{r.what}</Link> : r.what}</td><td style={{ minWidth: 200 }}>{r.why}{r.bad && <> <span className="tag bad">Urgent</span></>}</td><td style={{ minWidth: 150 }}>{r.who}</td><td className="num">{ago(r.since)}</td></tr>)}</Table> : <p>Nothing is held up.</p>}</>;
}
const WHERE: Record<string, string> = { api: 'Server', page: 'Page', browser: 'Browser', background: 'Background work' };
function Errors({ d, load }: { d: any[]; load: () => Promise<unknown> }) {
  const { shown, pager } = usePages(d, { size: 10, noun: 'errors', label: (r) => when(r.last_at) }), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const fixed = async (id: string) => { setBusy(true); setErr(''); try { await send('/api/system', { action: 'fixed', id }); } catch (e: any) { setErr(e.message); } finally { await load(); dispatchEvent(new Event('problems')); setBusy(false); } };
  return <><div><h2>Errors in the app</h2><p className="soft">The same error at the same place is counted, not repeated. Addresses, keys and ids are removed. Errors are kept for 30 days.</p></div><Fail text={err} />{pager}
    {d.length ? <Table label="Errors" head={['Last time', 'Where', 'What happened', 'Times', 'Error number', '']}>{shown.map((e: any) => <tr key={e.id}><td className="num">{when(e.last_at)}<div className="small soft">First: {when(e.first_at)}</div></td><td style={{ overflowWrap: 'anywhere', minWidth: 130 }}>{WHERE[e.source]}<div className="small soft">{e.place}</div></td><td style={{ overflowWrap: 'anywhere', minWidth: 220 }}>{e.message}{e.person && <div className="small soft">Last seen by {e.person}</div>}</td><td className="num">{e.count}</td><td className="num">{e.ref ?? '–'}</td><td><button disabled={busy} style={{ whiteSpace: 'nowrap' }} onClick={() => fixed(e.id)}>Mark as fixed</button></td></tr>)}</Table> : <p>No open errors.</p>}</>;
}
function SignIn({ d }: { d: any }) {
  const { shown, pager } = usePages(d.people as any[], { size: 10, noun: 'accounts', label: (r) => r.name });
  return <><div><h2>Sign-in activity</h2><p className="soft">Failed attempts of the last 7 days. After 8 wrong passwords an account waits 5 minutes.</p></div>{d.unknown > 0 && <p className="note">{d.unknown} attempt{d.unknown === 1 ? '' : 's'} used an email address that has no account. The address is not kept.</p>}{pager}
    <Table label="Accounts" head={['Person', 'Role', 'Last sign-in', 'Failed attempts', 'Signed in now']}>{shown.map((u: any) => <tr key={u.id}><td style={{ minWidth: 180 }}>{u.name}{!u.active && <> <span className="tag">Switched off</span></>}<div className="small soft">{u.email}</div></td><td>{u.role}</td><td className="num">{u.last_login_at ? when(u.last_login_at) : 'Never'}</td><td className="num">{u.wrong ? <><span className={`tag ${u.wrong >= 5 ? 'bad' : 'warn'}`}>{u.wrong}</span><div className="small soft">Last: {when(u.last_wrong)}</div></> : 0}</td><td className="num">{u.open ? 'Yes' : 'No'}</td></tr>)}</Table></>;
}
function Quality({ d }: { d: any[] }) {
  const share = (n: number, all: number) => `${Math.round((n / all) * 100)}%`;
  return <><div><h2>How well the AI works</h2><p className="soft">More corrections or wrong answers than in earlier weeks are a reason to look at the lessons.</p></div>
    <Table label="AI quality by week" head={['Week from', 'New tenders', 'Details corrected by people', 'Answers marked wrong', 'AI runs that failed']}>{d.map((w: any) => <tr key={w.week}><td className="num">{new Date(`${w.week}T12:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })}</td><td className="num">{w.tenders}</td><td className="num">{w.corrected}</td><td className="num">{w.good + w.wrong ? <>{w.wrong} of {w.good + w.wrong} judged <span className="soft">({share(w.wrong, w.good + w.wrong)})</span></> : <span className="soft">None judged</span>}</td><td className="num">{w.runs ? <>{w.failed} of {w.runs} <span className="soft">({share(w.failed, w.runs)})</span></> : <span className="soft">No runs</span>}</td></tr>)}</Table>
    <p><Link href="/evals">Open Evals and prompts</Link></p></>;
}
function History({ d }: { d: any[] }) {
  const { shown, pager } = usePages(d, { size: 10, noun: 'problems', label: (r) => when(r.started_at) });
  return <><div><h2>Problems in the last 30 days</h2><p className="soft">The app checks itself every minute. It cannot write anything down while it is switched off.</p></div>{pager}
    {d.length ? <Table label="Problems" head={['Started', 'Part', 'What happened', 'Lasted', 'Channel']}>{shown.map((p: any) => <tr key={p.id}><td className="num">{when(p.started_at)}</td><td className="num">{p.name}</td><td style={{ overflowWrap: 'anywhere', minWidth: 240 }}><span className={`tag ${p.state}`}>{STATE[p.state][0]}</span> {p.text}</td><td className="num">{p.ended_at ? span(+new Date(p.ended_at) - +new Date(p.started_at)) : <span className="tag info">Still open, {ago(p.started_at)}</span>}</td><td className="num">{p.told_at ? 'Told' : '–'}</td></tr>)}</Table> : <p>No problem was recorded.</p>}</>;
}

function Status({ initial, tabs }: { initial: any; tabs: React.ReactNode }) {
  const [d, setD] = useState(initial), [b, setB] = useState(initial.budget), [err, setErr] = useState(''), [said, setSaid] = useState(''), [busy, setBusy] = useState(false);
  const load = useCallback(() => send('/api/system', undefined, 'GET').then(setD, () => {}), []);
  const running = d.backup.latest?.status === 'running';
  useEffect(() => { if (running) return () => { setTimeout(() => dispatchEvent(new Event('problems')), 1500); }; }, [running]);
  useEffect(() => { const i = setInterval(() => { if (!document.hidden) load(); }, running ? 1500 : 10_000); return () => clearInterval(i); }, [load, running]);
  const act = async (f: () => Promise<unknown>, done: string) => { setBusy(true); setErr(''); setSaid(''); try { await f(); setSaid(done); } catch (e: any) { setErr(e.message); } finally { await load(); setBusy(false); } };
  const bad = d.checks.filter((c: any) => c.state === 'bad').length, warn = d.checks.filter((c: any) => c.state === 'warn').length, s = d.spent, num = (k: string, l: string, step = 'any') => <label>{l}<input type="number" min={0} step={step} value={b[k]} onChange={(e) => setB({ ...b, [k]: e.target.value === '' ? 0 : Number(e.target.value) })} /></label>;
  return <><div className="stack"><h1>System health</h1><p className="lede" role="status">{bad ? `${bad} problem${bad === 1 ? '' : 's'} need${bad === 1 ? 's' : ''} attention.` : warn ? `${warn} point${warn === 1 ? '' : 's'} to look at.` : d.failed.length ? 'All parts are running.' : 'Everything is working.'}{d.failed.length > 0 && ` ${d.failed.length} piece${d.failed.length === 1 ? '' : 's'} of work failed.`}</p></div>
    {tabs}<Fail text={err} />{said && <p className="note" role="status">{said}</p>}
    <section className="card" id="system-panel" role="tabpanel" aria-labelledby="tab-status"><h2>Parts of the system</h2><ul className="list">{d.checks.map((c: any) => <li key={c.name} className="sys"><strong>{c.name}</strong><span>{c.text}</span><span className={`tag ${STATE[c.state][1]}`}>{STATE[c.state][0]}</span></li>)}</ul></section>
    {d.failed.length > 0 && <section className="card"><div className="row between"><h2>Failed work</h2><button disabled={busy} onClick={() => act(() => send('/api/system', { action: 'retry' }), 'The failed work was started again.')}>Try all again</button></div><ul className="list">{d.failed.map((j: any) => <li key={j.id} className="row between"><span style={{ flex: '1 1 300px' }}><strong>{j.work}: </strong>{j.tenderId ? <Link href={`/tenders/${j.tenderId}`}>{j.about}</Link> : j.about}<span className="small soft" style={{ display: 'block' }}>{j.error || 'No reason was recorded.'}</span></span><button disabled={busy} onClick={() => act(() => send('/api/system', { action: 'retry', id: j.id }), 'The work was started again.')}>Try again</button></li>)}</ul></section>}
    <Safety d={d} busy={busy} act={act} />
    <section className="card"><h2>AI cost this month</h2>
      <div className="row"><strong className="mark">{usd(s.cost)}</strong>{s.limit > 0 && <span className="soft">of {usd(s.limit)}</span>}{s.over && <span className="tag bad">Used up</span>}</div>
      {s.limit > 0 && <span className="bar wide-bar" role="img" aria-label={`${Math.round(s.share * 100)}% used`}><span style={{ width: `${Math.min(100, s.share * 100)}%`, background: s.share >= 1 ? 'var(--bad)' : undefined }} /></span>}
      <p className="small soft">An estimate from {(s.in + s.out).toLocaleString('en-AU')} counted tokens and the prices below. The bill of the AI service decides.</p>
      {d.month.length > 0 && <div className="scroll" tabIndex={0} aria-label="Cost of each agent"><table><thead><tr>{['Agent', 'Runs', 'Tokens', 'Cost'].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{d.month.map((m: any) => <tr key={m.agent}><td>{AGENTS[m.agent as AgentId]?.name ?? m.agent}</td><td className="num">{m.runs}</td><td className="num">{m.tokens.toLocaleString('en-AU')}</td><td className="num">{usd(m.cost)}</td></tr>)}</tbody></table></div>}
      <form className="stack" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); act(() => send('/api/settings', { key: 'budget', value: b }, 'PUT'), 'Saved.'); }}><div className="form">{num('monthlyLimit', 'Limit for one month in US$ (0 means no limit)')}{num('inputPrice', 'US$ for a million input tokens')}{num('outputPrice', 'US$ for a million output tokens')}</div><p className="small soft">At the limit all agents stop. New files and assessments wait and go on in the next month, or when you raise the limit. Check the prices on the price list of your AI model.</p><button className="main" style={{ justifySelf: 'start' }} disabled={busy}>Save</button></form></section></>;
}

const size = (n: number) => (n < 1_048_576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1_048_576).toFixed(1)} MB`);
/** Backups and messages about problems. */
function Safety({ d, busy, act }: { d: any; busy: boolean; act: (f: () => Promise<unknown>, done: string) => Promise<void> }) {
  const b = d.backup, running = b.latest?.status === 'running', set = (x: object) => act(() => send('/api/settings', { key: 'alerts', value: { ...d.alerts, ...x } }, 'PUT'), 'Saved.');
  return <div className="two"><section className="card"><div className="row between"><h2>Backup</h2><button disabled={busy || running} onClick={() => act(() => send('/api/system', { action: 'backup' }), 'The backup has started.')}>{running ? <><span className="spin" aria-hidden="true" />Working…</> : 'Back up now'}</button></div>
      <p>{b.good ? <>Last good backup: <strong>{when(b.good.finished_at)}</strong>, {size(Number(b.good.size))}.</> : 'There is no backup yet.'}</p>
      {b.latest?.status === 'failed' && <p className="note bad">The last try failed. {b.latest.error}</p>}
      <label className="check"><input type="checkbox" checked={d.alerts.dailyBackup} disabled={busy} onChange={(e) => set({ dailyBackup: e.target.checked })} />Back up every day while the app runs</label>
      <p className="small soft" style={{ overflowWrap: 'anywhere' }}>Saved on the computer that runs the app, in {b.dir}. The newest {b.keep} are kept. A backup holds every document and account, so keep a second copy in a safe place.</p></section>
    <section className="card"><h2>Messages about problems</h2>
      <label className="check"><input type="checkbox" checked={d.alerts.enabled} disabled={busy} onChange={(e) => set({ enabled: e.target.checked })} />Send a message when a problem starts and when it ends</label>
      <p>{d.channel ? `Goes to ${d.channel}, the same channel as the reminders.` : 'No Microsoft Teams channel is connected, so nothing leaves this app. The number in the menu shows open problems.'}</p>
      <p className="small soft">Only real problems are sent, and only when they last about a minute. If the whole app stops, it cannot send anything. A monitoring service should ask /api/health for that.</p></section></div>;
}
