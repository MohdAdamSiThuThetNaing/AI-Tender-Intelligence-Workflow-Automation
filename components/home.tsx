'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Fail } from './ui';
import { MicButton, useVoice, VoiceBar } from './voice';

/** The greeting follows the clock of the person, not of the server. */
export function Hello({ name, text }: { name: string; text: string }) {
  const [part, setPart] = useState('Hello');
  useEffect(() => { const h = new Date().getHours(); setPart(h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'); }, []);
  return <header className="hello"><h1>{part}, {name}.<span>{text}</span></h1></header>;
}
/** Hands a typed or spoken question to the assistant page inside this browser tab. */
export function AskBar({ isAi }: { isAi: boolean }) {
  const router = useRouter(), [text, setText] = useState(''), [err, setErr] = useState('');
  const ask = (x: string) => { if (x.trim().length < 2) return; sessionStorage.setItem('ask', x.trim()); router.push('/assistant'); };
  const voice = useVoice((t) => { setText(t); ask(t); }, setErr);
  if (voice.state !== 'off') return <div className="stack"><VoiceBar v={voice} /><p className="small soft">Your question is sent to the AI service to be written down. This app does not save the recording.</p></div>;
  return <div className="stack"><form className="askbar" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16v11H11l-4 4v-4H4z" /></svg>
    <label className="sr" htmlFor="ask">Ask about your tenders</label><input id="ask" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about your tenders" autoComplete="off" />{isAi && <MicButton v={voice} disabled={false} />}<button className="main">Ask</button></form><Fail text={err} /></div>;
}
