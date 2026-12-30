'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { AGENTS, ASKABLE, type Askable } from '@/lib/agents/registry';
import { plain } from '@/lib/label';
import { AgentIcon } from './agent-icon';
import { Fail, send } from './ui';
import { MicButton, useVoice, VoiceBar } from './voice';
type Tender = { id: string; code: string; title: string };
type M = { role: 'user' | 'assistant'; text: string; sources?: any[]; provider?: string; unsupported?: boolean; agent?: Askable; question?: string; tender?: Tender };

const KNOWS: Record<Askable, string> = { assistant: 'Answers any question about your tenders.', watcher: 'Knows which files arrived, what it read in them and where it found it.', analyst: 'Knows why a tender got its score and which requirements we meet.' };
const START: Record<Askable, { all: string[]; one: string[] }> = {
  assistant: { all: ['Which tenders are closing within the next seven days?', 'Which tenders are waiting for approval?', 'Show all tenders we lost and the reasons why.'], one: ['What are the biggest risks in this tender?', 'What mandatory documents are missing?', 'What has changed since the original tender was received?'] },
  watcher: { all: ['Which files did you read today?', 'Which addenda has nobody read yet?'], one: ['Where did you find the closing date?', 'What did the last addendum change?'] },
  analyst: { all: ['Which open tenders fit us best, and why?', 'How do you work out the score?'], one: ['Why did you give this score?', 'Which requirements could not be judged, and why?'] },
};

/** One conversation. Every question carries the agent and the tender that were chosen at that moment. */
function useChat(first: M[] = []) {
  const [ms, setMs] = useState<M[]>(first), [text, setText] = useState(''), [busy, setBusy] = useState<Askable | null>(null), [err, setErr] = useState(''), run = useRef(0);
  const go = async (question: string, agent: Askable, tender?: Tender) => {
    if (!question.trim() || busy) return;
    const id = ++run.current, history = ms.slice(-8).map(({ role, text }) => ({ role, text: text.slice(0, 8000) }));
    setMs([...ms, { role: 'user', text: question, agent, tender }]); setText(''); setBusy(agent); setErr('');
    try { const r = await send('/api/assistant', { question, tenderId: tender?.id, history, agent }); if (run.current === id) setMs((m) => [...m, { role: 'assistant', text: r.answer, question, ...r, agent: r.agent ?? agent, tender }]); }
    catch (e: any) { if (run.current === id) { setErr(e.message); setText(question); setMs((m) => m.slice(0, -1)); } } finally { if (run.current === id) setBusy(null); }
  };
  // A late answer to an old conversation is dropped.
  const clear = () => { run.current++; setMs([]); setBusy(null); setErr(''); setText(''); };
  return { ms, text, setText, busy, err, setErr, go, clear };
}
const looking = (a: Askable) => (a === 'assistant' ? 'Looking through the register and documents…' : `The ${AGENTS[a].name} is looking through its records…`);

function Answer({ m, isAi, links }: { m: M; isAi?: boolean; links: boolean }) {
  return <div className="stack small" style={{ marginTop: 12, whiteSpace: 'normal' }}>{m.sources?.length ? <details><summary>{m.sources.length} source{m.sources.length === 1 ? '' : 's'}</summary><ul className="list" style={{ marginTop: 8 }}>{m.sources.map((s) => <li key={s.id}><div className="row">{s.tenderId && links ? <Link href={`/tenders/${s.tenderId}`}>{s.label}</Link> : <strong>{s.label}</strong>}{s.documentId && <a href={`/api/documents/${s.documentId}`}>Download</a>}</div><blockquote>{s.text.slice(0, 500)}</blockquote></li>)}</ul></details> : <span className="tag warn" style={{ justifySelf: 'start' }}>No supporting source found</span>}<span className="soft">Answered by: {AGENTS[m.agent ?? 'assistant'].name} ({plain(m.provider)})</span>{isAi && <Judge m={m} tenderId={m.tender?.id} />}</div>;
}

/** Questions about one tender, on its own page. */
export function Chat({ tender, isAi }: { tender: Tender; isAi?: boolean }) {
  const c = useChat(), [to, setTo] = useState<Askable>('assistant');
  const go = (question: string) => c.go(question, to, tender), voice = useVoice(go, c.setErr);
  return <div className="stack" style={{ gap: 18 }}>
    {isAi === false && <p className="note warn">AI is off. {to === 'assistant' ? 'The assistant can answer only a few fixed kinds of question.' : 'This agent can only show its records.'}</p>}
    <fieldset className="pick" disabled={!!c.busy}><legend className="sr">Which agent do you want to ask?</legend>{ASKABLE.map((a) => <label key={a}><input type="radio" name="agent" value={a} checked={to === a} onChange={() => setTo(a)} /><span><strong>{AGENTS[a].name}</strong><span className="small soft">{KNOWS[a]}</span></span></label>)}</fieldset>
    {c.ms.length > 0 && <div className="chat" aria-live="polite">{c.ms.map((m, i) => <div key={i} className={`msg ${m.role === 'user' ? 'me' : ''}`}>{m.role === 'user' && m.agent !== 'assistant' && <span className="small soft" style={{ display: 'block' }}>To the {AGENTS[m.agent!].name}</span>}{m.text}{m.role === 'assistant' && <Answer m={m} isAi={isAi} links={false} />}</div>)}
      {c.busy && <p className="soft">{looking(c.busy)}</p>}</div>}
    {!c.ms.length && <div className="row">{START[to].one.map((s) => <button key={s} onClick={() => go(s)} style={{ textAlign: 'left' }}>{s}</button>)}</div>}
    <Fail text={c.err} />
    {voice.state !== 'off' ? <VoiceBar v={voice} /> : <form className="row" style={{ flexWrap: 'nowrap' }} onSubmit={(e) => { e.preventDefault(); go(c.text); }}><label className="sr" htmlFor="q">Your question to the {AGENTS[to].name}</label><input id="q" value={c.text} onChange={(e) => c.setText(e.target.value)} placeholder={to === 'assistant' ? 'Ask a question' : `Ask the ${AGENTS[to].name}`} />{isAi && <MicButton v={voice} disabled={!!c.busy} />}<button className="main" disabled={!!c.busy}>Ask</button></form>}
  </div>;
}

export type AgentState = { id: Askable; enabled: boolean; isAi: boolean };
/** The conversation stays while a person looks at a source and comes back. Loading the page again or signing out ends it. */
let kept: { who: string; ms: M[] } = { who: '', ms: [] };

/** One place for all questions: choose an agent, choose a tender, ask. */
export function AskAi({ who, agents, tenders, agent, tender: start }: { who: string; agents: AgentState[]; tenders: Tender[]; agent: Askable; tender?: string }) {
  const c = useChat(kept.who === who ? kept.ms : []), [to, setTo] = useState<Askable>(agent), [about, setAbout] = useState(start ?? '');
  const tender = tenders.find((t) => t.id === about), now = agents.find((a) => a.id === to)!, body = useRef<HTMLDivElement>(null), field = useRef<HTMLTextAreaElement>(null);
  const isAi = (a?: Askable) => agents.find((x) => x.id === (a ?? 'assistant'))!.isAi;
  const go = (question: string) => { if (now.enabled) c.go(question, to, tender); };
  const voice = useVoice(go, c.setErr);
  useEffect(() => { kept = { who, ms: c.busy ? c.ms.slice(0, -1) : c.ms }; }, [who, c.ms, c.busy]);
  useEffect(() => { // The last question goes to the top, so a long answer is read from its beginning.
    const box = body.current, mine = box?.querySelectorAll<HTMLElement>('.msg.me'), last = mine?.[mine.length - 1]; if (box && last) box.scrollTop = last.offsetTop - 20; }, [c.ms.length, c.busy]);
  // A question that was typed on Home or in "Search or ask". It is about all tenders.
  const latest = useRef(c.go); latest.current = c.go;
  useEffect(() => { const f = () => { const x = sessionStorage.getItem('ask'); if (x) { sessionStorage.removeItem('ask'); setTo('assistant'); setAbout(''); latest.current(x, 'assistant'); } }; f(); addEventListener('ask', f); return () => removeEventListener('ask', f); }, []);
  const askNow = () => { go(c.text); field.current?.focus(); };
  return <div className="ask">
    <aside className="ask-side" aria-label="What to ask">
      <fieldset disabled={!!c.busy}><legend>Agent</legend>{agents.map((a) => <label key={a.id} className="who"><input className="sr" type="radio" name="agent" value={a.id} checked={to === a.id} onChange={() => setTo(a.id)} /><AgentIcon id={a.id} size={22} /><span><strong>{AGENTS[a.id].name}</strong><span className="small soft">{KNOWS[a.id]}</span></span>{!a.enabled && <span className="tag warn">Paused</span>}</label>)}</fieldset>
      <label className="ask-about">Tender<select value={about} disabled={!!c.busy} onChange={(e) => setAbout(e.target.value)}><option value="">All tenders</option>{tenders.map((t) => <option key={t.id} value={t.id}>{t.code} {t.title}</option>)}</select></label>
      <p className="small soft ask-note">Answers use only tenders that you are allowed to see. Check the sources before you act on an answer.{now.isAi && ' A spoken question is sent to the AI service to be written down. This app does not save the recording.'}</p>
    </aside>
    <section className="ask-main" aria-label="Conversation">
      <header className="ask-head"><div><h2>{AGENTS[to].name}</h2><p className="small soft">{tender ? `About ${tender.code} ${tender.title}` : 'About all tenders'}</p></div>{c.ms.length > 0 && <button onClick={() => { c.clear(); field.current?.focus(); }}>New conversation</button>}</header>
      <div className="ask-body" ref={body} tabIndex={0} role="region" aria-label="Questions and answers">
        {!now.enabled ? <p className="note warn">This agent is paused. An administrator can turn it on under Agents.</p> : !now.isAi && <p className="note warn">AI is off. {to === 'assistant' ? 'The assistant can answer only a few fixed kinds of question.' : 'This agent can only show its records.'}</p>}
        {!c.ms.length && now.enabled && <div className="ask-empty"><AgentIcon id={to} size={34} /><h3>{tender ? 'What do you want to know about this tender?' : 'What do you want to know?'}</h3><div className="ask-ideas">{START[to][tender ? 'one' : 'all'].map((s) => <button key={s} onClick={() => go(s)}>{s}</button>)}</div></div>}
        <div className="chat" aria-live="polite">{c.ms.map((m, i) => m.role === 'user' ? <div key={i} className="msg me">{(m.agent !== 'assistant' || m.tender) && <span className="small soft" style={{ display: 'block' }}>{[m.agent !== 'assistant' && `To the ${AGENTS[m.agent!].name}`, m.tender && `About ${m.tender.code}`].filter(Boolean).join('. ')}</span>}{m.text}</div>
          : <div key={i} className="reply"><span className="reply-icon"><AgentIcon id={m.agent ?? 'assistant'} size={20} /></span><div className="reply-text">{m.text}<Answer m={m} isAi={isAi(m.agent)} links /></div></div>)}
          {c.busy && <div className="reply"><span className="reply-icon"><AgentIcon id={c.busy} size={20} /></span><p className="soft"><span className="spin" aria-hidden="true" />{looking(c.busy)}</p></div>}</div>
      </div>
      <div className="ask-foot"><Fail text={c.err} />
        {voice.state !== 'off' ? <VoiceBar v={voice} /> : <form className="ask-form" onSubmit={(e) => { e.preventDefault(); askNow(); }}><label className="sr" htmlFor="q">Your question to the {AGENTS[to].name}</label>
          <textarea id="q" ref={field} rows={1} maxLength={2000} disabled={!now.enabled} value={c.text} onChange={(e) => c.setText(e.target.value)} placeholder={`Ask the ${AGENTS[to].name}`} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); askNow(); } }} />
          {now.isAi && now.enabled && <MicButton v={voice} disabled={!!c.busy} />}<button className="main" disabled={!!c.busy || !now.enabled || c.text.trim().length < 2}>Ask</button></form>}</div>
    </section>
  </div>;
}

/** What was wrong with an answer is the material that the Improvement Agent learns from. */
function Judge({ m, tenderId }: { m: M; tenderId?: string }) {
  const [at, setAt] = useState<'ask' | 'write' | 'done'>('ask'), [note, setNote] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const save = async (good: boolean) => { setBusy(true); setErr(''); try { await send('/api/assistant/feedback', { question: m.question, answer: m.text.slice(0, 8000), agent: m.agent, good, note: good ? undefined : note, tenderId }); setAt('done'); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };
  if (at === 'done') return <span className="soft" role="status">Thank you. Your answer was saved.</span>;
  return <div className="stack" style={{ gap: 8 }}>{at === 'ask' ? <div className="row" style={{ gap: '4px 14px' }}><span className="soft">Was this answer right?</span><button className="link" disabled={busy} onClick={() => save(true)}>Yes</button><button className="link" onClick={() => setAt('write')}>No</button></div>
    : <form className="stack" style={{ gap: 8, maxWidth: 560 }} onSubmit={(e) => { e.preventDefault(); save(false); }}><label>What was wrong, or what should it say?<textarea autoFocus required maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></label><p className="soft">Administrators can read this together with your question.</p><div className="row"><button className="main" disabled={busy || !note.trim()}>Send</button><button type="button" onClick={() => setAt('ask')}>Cancel</button></div></form>}<Fail text={err} /></div>;
}
