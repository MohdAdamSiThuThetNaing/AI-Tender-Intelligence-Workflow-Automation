'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

/** The greeting follows the clock of the person, not of the server. */
export function Hello({ name, text }: { name: string; text: string }) {
  const [part, setPart] = useState('Hello');
  useEffect(() => { const h = new Date().getHours(); setPart(h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'); }, []);
  return <header className="hello"><h1>{part}, {name}.<span>{text}</span></h1></header>;
}
/** Hands a question to the assistant page inside this browser tab. */
export function AskBar() {
  const router = useRouter(), [text, setText] = useState('');
  return <form className="askbar" onSubmit={(e) => { e.preventDefault(); if (text.trim().length < 2) return; sessionStorage.setItem('ask', text.trim()); router.push('/assistant'); }}>
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16v11H11l-4 4v-4H4z" /></svg>
    <label className="sr" htmlFor="ask">Ask about your tenders</label><input id="ask" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about your tenders" autoComplete="off" /><button className="main">Ask</button></form>;
}
