'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { AGENTS, ASKABLE, type Askable } from '@/lib/agents/registry';
import { plain } from '@/lib/label';
import { Fail, send } from './ui';
import { MicButton, useVoice, VoiceBar } from './voice';
type M = { role: 'user' | 'assistant'; text: string; sources?: any[]; provider?: string; unsupported?: boolean; agent?: Askable; question?: string };

const KNOWS: Record<Askable, string> = { assistant: 'Answers any question about your tenders.', watcher: 'Knows which files arrived, what it read in them and where it found it.', analyst: 'Knows why a tender got its score and which requirements we meet.' };
const START: Record<'watcher' | 'analyst', { all: string[]; one: string[] }> = {
  watcher: { all: ['Which files did you read today?', 'Which addenda has nobody read yet?'], one: ['Where did you find the closing date?', 'What did the last addendum change?'] },
  analyst: { all: ['Which open tenders fit us best, and why?', 'How do you work out the score?'], one: ['Why did you give this score?', 'Which requirements could not be judged, and why?'] },
};
/** "agent" fixes the agent. Without it, the person chooses. */
export function Chat({ tenderId, suggestions = [], provider, isAi, agent }: { tenderId?: string; suggestions?: string[]; provider?: string; isAi?: boolean; agent?: Askable }) {
  const [ms, setMs] = useState<M[]>([]), [text, setText] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [to, setTo] = useState<Askable>(agent ?? 'assistant');
  const go = async (question: string) => {
    if (!question.trim() || busy) return;
    const history = ms.slice(-8).map(({ role, text }) => ({ role, text: text.slice(0, 8000) }));
    setMs([...ms, { role: 'user', text: question, agent: to }]); setText(''); setBusy(true); setErr('');
    try { const r = await send('/api/assistant', { question, tenderId, history, agent: to }); setMs((m) => [...m, { role: 'assistant', text: r.answer, question, ...r }]); } catch (e: any) { setErr(e.message); setText(question); setMs((m) => m.slice(0, -1)); } finally { setBusy(false); }
  };
  const voice = useVoice((t) => latest.current(t), setErr);
  // A question that was typed in "Search or ask".
  const latest = useRef(go); latest.current = go;
  useEffect(() => { if (tenderId || agent) return; const f = () => { const x = sessionStorage.getItem('ask'); if (x) { sessionStorage.removeItem('ask'); latest.current(x); } }; f(); addEventListener('ask', f); return () => removeEventListener('ask', f); }, [tenderId, agent]);
  const first = to === 'assistant' ? suggestions : START[to][tenderId ? 'one' : 'all'];
  return <div className="stack" style={{ gap: 18 }}>
    {isAi === false && <p className="note warn">AI is off. {to === 'assistant' ? 'The assistant can answer only a few fixed kinds of question.' : 'This agent can only show its records.'}</p>}
    {!agent && <fieldset className="pick" disabled={busy}><legend className="sr">Which agent do you want to ask?</legend>{ASKABLE.map((a) => <label key={a}><input type="radio" name="agent" value={a} checked={to === a} onChange={() => setTo(a)} /><span><strong>{AGENTS[a].name}</strong><span className="small soft">{KNOWS[a]}</span></span></label>)}</fieldset>}
    {ms.length > 0 && <div className="chat" aria-live="polite">{ms.map((m, i) => <div key={i} className={`msg ${m.role === 'user' ? 'me' : ''}`}>{m.role === 'user' && !agent && m.agent !== 'assistant' && <span className="small soft" style={{ display: 'block' }}>To the {AGENTS[m.agent!].name}</span>}{m.text}
      {m.role === 'assistant' && <div className="stack small" style={{ marginTop: 12, whiteSpace: 'normal' }}>{m.sources?.length ? <details><summary>{m.sources.length} source{m.sources.length === 1 ? '' : 's'}</summary><ul className="list" style={{ marginTop: 8 }}>{m.sources.map((s) => <li key={s.id}><div className="row">{s.tenderId && !tenderId ? <Link href={`/tenders/${s.tenderId}`}>{s.label}</Link> : <strong>{s.label}</strong>}{s.documentId && <a href={`/api/documents/${s.documentId}`}>Download</a>}</div><blockquote>{s.text.slice(0, 500)}</blockquote></li>)}</ul></details> : <span className="tag warn" style={{ justifySelf: 'start' }}>No supporting source found</span>}<span className="soft">Answered by: {AGENTS[m.agent ?? 'assistant'].name} ({plain(m.provider)})</span>{isAi && <Judge m={m} tenderId={tenderId} />}</div>}</div>)}
      {busy && <p className="soft">{to === 'assistant' ? 'Looking through the register and documents…' : `The ${AGENTS[to].name} is looking through its records…`}</p>}</div>}
    {!ms.length && <div className="row">{first.map((s) => <button key={s} onClick={() => go(s)} style={{ textAlign: 'left' }}>{s}</button>)}</div>}
    <Fail text={err} />
    {voice.state !== 'off' ? <VoiceBar v={voice} /> : <form className="row" style={{ flexWrap: 'nowrap' }} onSubmit={(e) => { e.preventDefault(); go(text); }}><label className="sr" htmlFor="q">Your question to the {AGENTS[to].name}</label><input id="q" value={text} onChange={(e) => setText(e.target.value)} placeholder={to === 'assistant' ? 'Ask a question' : `Ask the ${AGENTS[to].name}`} />{isAi && <MicButton v={voice} disabled={busy} />}<button className="main" disabled={busy}>Ask</button></form>}
    {provider && <p className="small soft">Answers use only tenders that you are allowed to see. Check the sources before you act on an answer.{isAi && ' A spoken question is sent to the AI service to be written down. This app does not save the recording.'}</p>}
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
