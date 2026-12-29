'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { plain } from '@/lib/label';
import { Fail, send } from './ui';
import { MicButton, useVoice, VoiceBar } from './voice';
type M = { role: 'user' | 'assistant'; text: string; sources?: any[]; provider?: string; unsupported?: boolean };
export function Chat({ tenderId, suggestions, provider, isAi }: { tenderId?: string; suggestions: string[]; provider?: string; isAi?: boolean }) {
  const [ms, setMs] = useState<M[]>([]), [text, setText] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const go = async (question: string) => {
    if (!question.trim() || busy) return;
    const history = ms.slice(-8).map(({ role, text }) => ({ role, text: text.slice(0, 8000) }));
    setMs([...ms, { role: 'user', text: question }]); setText(''); setBusy(true); setErr('');
    try { const r = await send('/api/assistant', { question, tenderId, history }); setMs((m) => [...m, { role: 'assistant', text: r.answer, ...r }]); } catch (e: any) { setErr(e.message); setText(question); setMs((m) => m.slice(0, -1)); } finally { setBusy(false); }
  };
  const voice = useVoice((t) => latest.current(t), setErr);
  // A question that was typed in "Search or ask".
  const latest = useRef(go); latest.current = go;
  useEffect(() => { if (tenderId) return; const f = () => { const x = sessionStorage.getItem('ask'); if (x) { sessionStorage.removeItem('ask'); latest.current(x); } }; f(); addEventListener('ask', f); return () => removeEventListener('ask', f); }, [tenderId]);
  return <div className="stack" style={{ gap: 18 }}>
    {isAi === false && <p className="note warn">AI is off. The assistant can answer only a few fixed kinds of question.</p>}
    <div className="chat" aria-live="polite">{ms.map((m, i) => <div key={i} className={`msg ${m.role === 'user' ? 'me' : ''}`}>{m.text}
      {m.role === 'assistant' && <div className="stack small" style={{ marginTop: 12, whiteSpace: 'normal' }}>{m.sources?.length ? <details><summary>{m.sources.length} source{m.sources.length === 1 ? '' : 's'}</summary><ul className="list" style={{ marginTop: 8 }}>{m.sources.map((s) => <li key={s.id}><div className="row">{s.tenderId && !tenderId ? <Link href={`/tenders/${s.tenderId}`}>{s.label}</Link> : <strong>{s.label}</strong>}{s.documentId && <a href={`/api/documents/${s.documentId}`}>Download</a>}</div><blockquote>{s.text.slice(0, 500)}</blockquote></li>)}</ul></details> : <span className="tag warn" style={{ justifySelf: 'start' }}>No supporting source found</span>}<span className="soft">Answered by: {plain(m.provider)}</span></div>}</div>)}
      {busy && <p className="soft">Looking through the register and documents…</p>}</div>
    {!ms.length && <div className="row">{suggestions.map((s) => <button key={s} onClick={() => go(s)} style={{ textAlign: 'left' }}>{s}</button>)}</div>}
    <Fail text={err} />
    {voice.state !== 'off' ? <VoiceBar v={voice} /> : <form className="row" style={{ flexWrap: 'nowrap' }} onSubmit={(e) => { e.preventDefault(); go(text); }}><label className="sr" htmlFor="q">Your question</label><input id="q" value={text} onChange={(e) => setText(e.target.value)} placeholder={isAi ? 'Ask a question, or press the microphone' : 'Ask a question'} />{isAi && <MicButton v={voice} disabled={busy} />}<button className="main" disabled={busy}>Ask</button></form>}
    {provider && <p className="small soft">Answers use only tenders that you are allowed to see. Check the sources before you act on an answer.{isAi && ' A spoken question is sent to the AI service to be written down. This app does not save the recording.'}</p>}
  </div>;
}
