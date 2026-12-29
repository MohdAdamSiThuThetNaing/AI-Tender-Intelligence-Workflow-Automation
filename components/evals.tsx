'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { AGENTS } from '@/lib/agents/registry';
import { plain } from '@/lib/label';
import type { Learner } from '@/lib/settings';
import { usePages } from './pager';
import { Fail, send } from './ui';

const when = (d: string) => new Date(d).toLocaleString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const STATE: Record<string, [string, string]> = { queued: ['Waiting to start', 'info'], running: ['Testing now', 'info'], fine: ['Nothing to improve', ''], ready: ['Waiting for you', 'warn'], dropped: ['No suggestion', ''], failed: ['Failed', 'bad'], approved: ['Approved', 'good'], rejected: ['Rejected', ''] };
const count = (cases: any[], k: 'before' | 'after') => cases.filter((c) => c[k]).length;
type Act = (key: string, x: object, done: string) => Promise<boolean>;

export function EvalsView({ initial }: { initial: any }) {
  const [d, setD] = useState(initial), [err, setErr] = useState(''), [busy, setBusy] = useState(''), [said, setSaid] = useState('');
  const load = useCallback(() => send('/api/improve', undefined, 'GET').then(setD, () => {}), []);
  const live = d.checks.some((c: any) => ['queued', 'running'].includes(c.status));
  useEffect(() => { const i = setInterval(() => { if (!document.hidden) load(); }, live ? 2000 : 20_000); return () => clearInterval(i); }, [load, live]);
  const act: Act = async (key, x, done) => { setBusy(key); setErr(''); setSaid(''); try { await send('/api/improve', x); setSaid(done); return true; } catch (e: any) { setErr(e.message); return false; } finally { await load(); setBusy(''); } };
  const ready = d.checks.filter((c: any) => c.status === 'ready'), past = d.checks.filter((c: any) => c.status !== 'ready');
  const { shown, pager } = usePages(past as any[], { size: 8, noun: 'checks', label: (c) => when(c.created_at) });

  return <>
    <div className="stack"><h1>Evals and prompts</h1><p className="lede">The Improvement Agent learns from what people correct. It tests each lesson, and you decide whether the other agents may use it.</p></div>
    {!d.isAi && <p className="note warn">AI is off. Corrections are still collected, but nothing can be tested.</p>}
    {!d.enabled && <p className="note">The Improvement Agent is paused. <Link href="/agents">Turn it on under Agents.</Link></p>}
    <Fail text={err} />{said && !(ready.length && /has started/.test(said)) && <p className="note" role="status">{said}</p>}
    {ready.map((c: any) => <Suggestion key={c.id} c={c} act={act} busy={busy} />)}
    <div className="three">{d.agents.map((a: any) => {
      const last = d.checks.find((c: any) => c.agent === a.id && c.cases.length), open = d.checks.find((c: any) => c.agent === a.id && ['queued', 'running', 'ready'].includes(c.status));
      const good = last && (last.status === 'approved' ? count(last.cases, 'after') : count(last.cases, 'before'));
      return <section key={a.id} className="card"><h2>{AGENTS[a.id as Learner].name}</h2>
        {last ? <div><strong className="mark">{good} of {last.cases.length}</strong><p className="small soft">right in the last test, {when(last.created_at)}</p></div> : <p className="soft">Not tested yet.</p>}
        <p>{a.fresh ? `${a.fresh} new correction${a.fresh === 1 ? '' : 's'} ${last ? ' since then' : ''}.` : 'No new corrections.'}{a.fresh > 0 && a.fresh < d.minNew && <span className="soft"> A check starts by itself at {d.minNew}.</span>}</p>
        <p className="small soft">Uses {a.version ? `version ${a.version}, with ${a.rules.length} lesson${a.rules.length === 1 ? '' : 's'}` : 'the built-in prompt'}.</p>
        <button style={{ justifySelf: 'start' }} disabled={!!busy || !!open || !d.isAi || !d.enabled} onClick={() => act(a.id, { action: 'check', agent: a.id }, `The check of the ${AGENTS[a.id as Learner].name} has started. You can leave this page.`)}>{open ? (open.status === 'ready' ? 'Decide first' : 'Testing…') : 'Test now'}</button></section>;
    })}</div>
    {d.gaps.length > 0 && <section className="card"><h2>Missing in the company profile</h2><p className="soft">The Analyst could not judge these, but a person could. If the answer holds for the whole company, add it to the profile. <Link href="/settings">Open Settings</Link></p>
      <ul className="list">{d.gaps.map((g: any) => <li key={g.id}><strong>{g.text}</strong><p className="small">{g.status === 'met' ? 'Met' : 'Not met'}{g.rationale && `: ${g.rationale}`} <Link href={`/tenders/${g.tender_id}`}>{g.code}</Link></p></li>)}</ul></section>}
    <section className="card"><h2>Prompts in use</h2>{d.agents.map((a: any) => <Prompt key={a.id} a={a} act={act} busy={busy} />)}</section>
    <section className="card"><h2>Earlier checks</h2>{pager}{past.length ? <ul className="list">{shown.map((c: any) => <li key={c.id}><details><summary style={{ color: 'var(--ink)', width: '100%' }}><span className="row" style={{ display: 'inline-flex', verticalAlign: 'middle' }}><strong>{AGENTS[c.agent as Learner].name}</strong><span className={`tag ${STATE[c.status][1]}`}>{STATE[c.status][0]}</span><span className="small soft">{when(c.created_at)}, {c.asked_by_name ? `started by ${c.asked_by_name}` : 'started by itself'}</span></span></summary>
      <div className="stack" style={{ marginTop: 12 }}>{c.note && <p>{plain(c.note)}</p>}{c.decided_by_name && <p className="small soft">{STATE[c.status][0]} by {c.decided_by_name}, {when(c.decided_at)}</p>}{c.rules_after && <Diff before={c.rules_before} after={c.rules_after} />}{c.cases.length > 0 && <Cases cases={c.cases} />}</div></details></li>)}</ul> : <p className="soft">No agent has been checked yet.</p>}</section>
  </>;
}

function Suggestion({ c, act, busy }: { c: any; act: Act; busy: string }) {
  const [no, setNo] = useState(false), [note, setNote] = useState(''), name = AGENTS[c.agent as Learner].name, n = c.cases.length;
  const hidden = c.cases.filter((x: any) => x.kind === 'correction' && !x.before && !x.seen), solved = hidden.filter((x: any) => x.after).length;
  return <section className="card now" aria-label={`Suggestion for the ${name}`}><h2>A lesson for the {name}</h2>
    <Diff before={c.rules_before} after={c.rules_after} />
    {c.why && <p><strong>Why:</strong> {c.why}</p>}
    <div className="versus"><div><span className="small soft">Now</span><strong>{count(c.cases, 'before')} of {n}</strong></div><div><span className="small soft">With this lesson</span><strong>{count(c.cases, 'after')} of {n}</strong></div></div>
    <p className="small soft">{hidden.length ? `${solved} of the ${hidden.length} mistakes that the agent did not see while writing are also right now.` : 'There were too few mistakes to keep some hidden, so these results come from the same corrections that the lesson was written from.'} Nothing that worked before broke.</p>
    <details><summary>See all {n} test cases</summary><div style={{ marginTop: 12 }}><Cases cases={c.cases} /></div></details>
    {no ? <form className="stack" onSubmit={(e) => { e.preventDefault(); act(c.id, { action: 'reject', id: c.id, note }, 'The suggestion was rejected. Nothing has changed.'); }}><label>Why do you reject it?<textarea autoFocus required maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></label><div className="row"><button className="danger" disabled={!!busy || !note.trim()}>Reject</button><button type="button" onClick={() => setNo(false)}>Cancel</button></div></form>
      : <div className="row"><button className="main" disabled={!!busy} onClick={() => act(c.id, { action: 'approve', id: c.id }, `Approved. The ${name} uses it from now on. Finished work does not change.`)}>Approve and use</button><button disabled={!!busy} onClick={() => setNo(true)}>Reject</button></div>}
  </section>;
}
const Diff = ({ before, after }: { before: string[]; after: string[] }) => <ul className="diff">{[...before.filter((r) => !after.includes(r)).map((r) => [r, 'Removed', 'bad']), ...after.map((r) => (before.includes(r) ? [r, 'Kept', ''] : [r, 'New', 'good']))].map(([r, t, c]) => <li key={t + r}><span className={`tag ${c}`}>{t}</span><span style={t === 'Removed' ? { textDecoration: 'line-through' } : undefined}>{r}</span></li>)}</ul>;

const Cases = ({ cases }: { cases: any[] }) => { const two = cases.some((c) => c.after !== null), mark = (ok: boolean, got: string) => <><span className={`tag ${ok ? 'good' : 'bad'}`}>{ok ? 'Right' : 'Wrong'}</span>{!ok && got && <div className="small soft" style={{ marginTop: 4 }}>{got}</div>}</>;
  return <div className="scroll" tabIndex={0} aria-label="Test cases"><table><thead><tr>{['Case', 'Should be', two ? 'Before' : 'Result', ...(two ? ['With the lesson'] : [])].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{cases.map((c) => <tr key={c.key}><td style={{ minWidth: 220, overflowWrap: 'anywhere' }}>{c.tenderId ? <Link href={`/tenders/${c.tenderId}`}>{c.label}</Link> : c.label}<div className="small soft">{c.kind === 'built-in' ? 'Fixed example' : 'Corrected by a person'}</div></td><td style={{ minWidth: 130, overflowWrap: 'anywhere' }}>{c.expected}</td><td style={{ minWidth: 120, overflowWrap: 'anywhere' }}>{mark(c.before, c.got)}</td>{two && <td style={{ minWidth: 120, overflowWrap: 'anywhere' }}>{mark(c.after, c.gotAfter)}</td>}</tr>)}</tbody></table></div>; };

function Prompt({ a, act, busy }: { a: any; act: Act; busy: string }) {
  const name = AGENTS[a.id as Learner].name, use = (v: number) => act(`${a.id}${v}`, { action: 'use', agent: a.id, version: v }, v ? `The ${name} uses the lessons of version ${v} again.` : `The ${name} uses only the built-in prompt.`);
  return <details className="prompt"><summary><strong>{name}</strong> <span className="small soft">{a.version ? `Version ${a.version}, ${a.rules.length} lesson${a.rules.length === 1 ? '' : 's'}` : 'Built-in prompt'}</span></summary><div className="stack" style={{ gap: 14, marginTop: 12 }}>
    {a.rules.length > 0 && <div><h3>Lessons</h3><ul>{a.rules.map((r: string) => <li key={r}>{r}</li>)}</ul></div>}
    <div><h3>Built-in prompt</h3><p className="small soft">It is part of the program. No agent can change it.</p><pre tabIndex={0}>{a.prompt}</pre></div>
    {a.versions.length > 0 && <div><h3>Versions</h3><ul className="list">{[...a.versions, { version: 0, note: 'Built-in prompt without lessons', rules: [] }].map((v: any) => <li key={v.version} className="row between"><span style={{ flex: '1 1 260px' }}><strong>Version {v.version}</strong>{v.version === a.version && <> <span className="tag good">In use</span></>}<div className="small soft">{v.note}{v.by && <div>By {v.by}, {when(v.created_at)}</div>}</div></span>{v.version !== a.version && <button disabled={!!busy} onClick={() => use(v.version)}>Use this version</button>}</li>)}</ul></div>}
  </div></details>;
}
