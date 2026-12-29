'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { AGENTS, AGENT_IDS, type AgentId } from '@/lib/agents/registry';
import { plain } from '@/lib/label';
import { Chat } from './chat';
import { usePages } from './pager';
import { Upload } from './today';
import { Fail, send } from './ui';

const time = (d: string) => new Date(d).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const secs = (n: number) => (n < 1 ? 'Under 1 second' : `${n < 10 ? n.toFixed(1) : Math.round(n)} seconds`);
const ICON: Record<AgentId, string> = { watcher: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9.200a2.800 2.800 0 100 5.600 2.800 2.800 0 000-5.600', analyst: 'M12 4v16M7 20h10M5 7h14M5 7l-2.500 6h5zM19 7l-2.500 6h5z', assistant: 'M4 5h16v11H11l-4 4v-4H4zM8 9h8M8 12h5', improver: 'M4 17l5-5 3.500 3.500L20 8M15 8h5v5' };
/** The state in words and as a colour. */
const state = (a: any): [string, string] => (!a.enabled ? ['Paused', 'off'] : a.running ? ['Working now', 'busy'] : a.waiting ? [`${a.waiting} waiting`, 'busy'] : a.lastStatus === 'failed' ? ['Last run failed', 'bad'] : ['Ready', 'ok']);

export function AgentsView({ initial, tenders }: { initial: any; tenders: { id: string; code: string; title: string }[] }) {
  const [d, setD] = useState(initial), [id, setId] = useState<AgentId>('watcher'), [all, setAll] = useState(true);
  const load = useCallback(() => send('/api/agents', undefined, 'GET').then(setD, () => {}), []);
  useEffect(() => { const i = setInterval(() => { if (!document.hidden) load(); }, 2000); return () => clearInterval(i); }, [load]);
  const get = (x: AgentId) => d.agents.find((a: any) => a.id === x);
  const node = (x: AgentId) => { const a = get(x), [text, tone] = state(a); return <button className={`node ${tone}`} aria-pressed={id === x} onClick={() => setId(x)}>
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.700" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={ICON[x]} /></svg>
    <span><strong>{AGENTS[x].name}</strong><span className="small">{AGENTS[x].short}</span><span className="pulse"><i aria-hidden="true" />{text}</span></span></button>; };
  const runs = d.runs.filter((r: any) => all || r.agent === id), a = get(id);
  const { shown, pager } = usePages(runs as any[], { size: 10, noun: 'runs', label: (r) => time(r.started_at), reset: all ? 'all' : id });

  return <>
    <div className="stack"><h1>Agents</h1><p className="lede">Three agents read, compare and answer. A fourth learns from corrections. People make every decision.</p></div>
    <section className="flow" aria-label="How the agents work together">
      <div className="line"><span className="end">Email or file</span><Arrow on={!!get('watcher').running} />{node('watcher')}<Arrow on={!!get('analyst').running} />{node('analyst')}<Arrow /><span className="end people">People decide<span className="small">Pursue, then Go or No-Go</span></span></div>
      <div className="line second"><span className="end">A question</span><Arrow on={!!get('assistant').running} />{node('assistant')}<Arrow /><span className="end">An answer with sources</span></div>
      <div className="line second"><span className="end">Corrections</span><Arrow on={!!get('improver').running} />{node('improver')}<Arrow /><span className="end">A lesson for approval</span></div>
    </section>
    <Agent key={id} a={a} can={d.can} tenders={tenders} reload={load} />
    <section className="card"><div className="row between"><h2>What the agents did</h2><div className="tabs" role="group" aria-label="Show"><button aria-pressed={all} onClick={() => setAll(true)}>All agents</button><button aria-pressed={!all} onClick={() => setAll(false)}>{AGENTS[id].name}</button></div></div>
      {pager}{runs.length ? <div className="scroll" tabIndex={0} aria-label="Agent work"><table><thead><tr>{['Started', 'Agent', 'Work', 'Result', 'Time', 'Worked with'].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{shown.map((r: any) => <tr key={r.id}><td className="num" suppressHydrationWarning>{time(r.started_at)}</td><td className="num">{AGENTS[r.agent as AgentId].name}</td>
        <td style={{ minWidth: 200, overflowWrap: 'anywhere' }}>{r.label}{r.person && r.agent === 'assistant' && <div className="small soft">Asked by {r.person}</div>}</td>
        <td style={{ minWidth: 230 }}>{r.status === 'running' ? <span className="tag info"><span className="spin" aria-hidden="true" />Working…</span> : r.status === 'failed' ? <><span className="tag bad">Failed</span> {plain(r.error) || 'The work was interrupted.'}</> : r.summary}{r.tenders.length > 0 && <div className="row small" style={{ gap: 10 }}>{r.tenders.map((t: any) => <Link key={t.id} href={`/tenders/${t.id}`}>{t.code}</Link>)}</div>}</td>
        <td className="num">{r.finished_at ? secs((+new Date(r.finished_at) - +new Date(r.started_at)) / 1000) : '–'}</td><td>{plain(r.provider) || '–'}{r.tokens_in + r.tokens_out > 0 && <div className="small soft">{(r.tokens_in + r.tokens_out).toLocaleString('en-AU')} tokens</div>}</td></tr>)}</tbody></table></div>
        : <p className="soft">No work has been recorded yet. {id === 'watcher' ? 'Add a file above to start.' : ''}</p>}</section>
  </>;
}
const Arrow = ({ on }: { on?: boolean }) => <span className={`arrow ${on ? 'on' : ''}`} aria-hidden="true" />;

function Agent({ a, can, tenders, reload }: { a: any; can: any; tenders: any[]; reload: () => Promise<unknown> }) {
  const id = a.id as AgentId, info = AGENTS[id];
  const [err, setErr] = useState(''), [busy, setBusy] = useState(''), [said, setSaid] = useState(''), [result, setResult] = useState<[string, string][] | null>(null), [pick, setPick] = useState('');
  const run = async (name: string, f: () => Promise<void>) => { setBusy(name); setErr(''); setSaid(''); try { await f(); } catch (e: any) { setErr(e.message); } finally { await reload(); setBusy(''); } };
  const set = (x: object) => send(`/api/agents/${id}`, x);
  return <section className="card agent" aria-label={info.name}>
    <div className="row between"><div><h2>{info.name}</h2><p className="soft">Starts: {info.starts.charAt(0).toLowerCase() + info.starts.slice(1)}.</p></div>
      {can.manage ? <button className="switch" role="switch" aria-checked={a.enabled} disabled={!!busy} onClick={() => run('switch', async () => { await set({ action: 'switch', enabled: !a.enabled }); })}><i aria-hidden="true" />{a.enabled ? 'On' : 'Paused'}</button> : <span className={`tag ${a.enabled ? 'good' : 'warn'}`}>{a.enabled ? 'On' : 'Paused'}</span>}</div>
    {!a.enabled && <p className="note">{id === 'assistant' ? 'Questions are refused while this agent is paused.' : 'New work waits and nothing is lost. It continues when the agent is turned on.'}</p>}
    <dl className="tally">{([['Last 24 hours', `${a.day} run${a.day === 1 ? '' : 's'}`], ['Failed', a.failed], ['Usual time', a.seconds === null ? '–' : secs(a.seconds)], ...(a.isAi ? [['Tokens', a.tokens.toLocaleString('en-AU')]] : [])] as [string, any][]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    <div className="two"><div className="stack" style={{ gap: 18 }}>
      <div><h3>What it does</h3><ul>{info.does.map((x) => <li key={x}>{x}</li>)}</ul></div><div><h3>What it never does</h3><ul>{info.never.map((x) => <li key={x}>{x}</li>)}</ul></div></div>
      <div className="stack try" style={{ gap: 14 }}><h3>{id === 'watcher' ? 'Give it something to read' : id === 'analyst' ? 'Ask for a new assessment' : id === 'improver' ? 'What it found' : 'Ask it something'}</h3>
        {id === 'watcher' && (can.files ? <><Upload text="Drop a tender file or an email here" onDone={reload} /><p>New email is read by itself. <Link href="/inbox">Open the inbox</Link></p></> : <p className="soft">Your role cannot add files.</p>)}
        {id === 'analyst' && (can.edit ? tenders.length ? <form className="stack" onSubmit={(e) => { e.preventDefault(); run('assess', async () => { const t = await send(`/api/tenders/${pick}`, undefined, 'GET'); await send(`/api/tenders/${pick}/actions`, { action: 'reassess', version: t.tender.version }); setSaid('Started. The result appears in the list below.'); }); }}>
          <label>Tender<select required value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Choose…</option>{tenders.map((t) => <option key={t.id} value={t.id}>{t.code} {t.title}</option>)}</select></label><button className="main" style={{ justifySelf: 'start' }} disabled={!!busy || !pick}>{busy === 'assess' ? 'Starting…' : 'Assess now'}</button></form> : <p className="soft">There is no open tender.</p> : <p className="soft">Only the Tender Coordinator can start an assessment by hand.</p>)}
        {id === 'assistant' && (a.enabled ? <Chat isAi={a.isAi} agent="assistant" suggestions={['Which tenders are closing within the next seven days?', 'Which tenders are waiting for approval?']} /> : <p className="soft">Turn the agent on first.</p>)}
        {id === 'improver' && (can.manage ? <><p>Its suggestions, tests and earlier versions are on their own page.</p><Link className="btn" style={{ justifySelf: 'start' }} href="/evals">Open Evals and prompts</Link></> : <p className="soft">An administrator sees its suggestions.</p>)}
        {(id === 'watcher' || id === 'analyst') && a.enabled && <><h3 style={{ marginTop: 14 }}>Ask it something</h3><Chat isAi={a.isAi} agent={id} /></>}
      </div></div>
    <div className="row between foot"><p>Works with: <strong>{plain(a.provider)}</strong></p>
      {can.manage && <button disabled={!!busy} onClick={() => run('test', async () => { setResult(null); setResult((await set({ action: 'test' })).result); })}>{busy === 'test' ? 'Testing…' : 'Test this agent'}</button>}</div>
    <Fail text={err} />{said && <p role="status">{said}</p>}
    {result && <div className="found" role="status"><h3>Test result</h3><p className="small soft">An invented example. Nothing was registered.</p><dl>{result.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div>}
  </section>;
}
