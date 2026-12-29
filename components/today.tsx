'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CATEGORIES } from '@/lib/ai/types';
import { plain } from '@/lib/label';
import { Fail, send } from './ui';

export function Upload({ tenderId, onDone, text }: { tenderId?: string; onDone?: () => void; text: string }) {
  const input = useRef<HTMLInputElement>(null), router = useRouter();
  const [over, setOver] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const go = async (files: FileList | null) => {
    if (!files?.length) return;
    const f = new FormData(); for (const x of files) f.append('files', x); if (tenderId) f.append('tenderId', tenderId);
    setBusy(true); setErr('');
    try { await send('/api/intake', f); onDone?.(); router.refresh(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); if (input.current) input.current.value = ''; }
  };
  return <div className="stack"><div className={`drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); go(e.dataTransfer.files); }}>
    <p>{text}</p><button className="main" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Uploading…' : 'Choose files'}</button><span className="small soft">PDF, Word, Excel, email (.eml) or ZIP</span>
    <input ref={input} type="file" multiple hidden accept=".pdf,.docx,.xlsx,.eml,.zip,.txt" onChange={(e) => go(e.target.files)} /></div><Fail text={err} /></div>;
}

export function AddTender() {
  const [manual, setManual] = useState(false), [err, setErr] = useState(''), [similar, setSimilar] = useState(false), router = useRouter();
  return <section className="card"><h2>Add a tender</h2><Upload text="Drop tender files or emails here" />
    {!manual ? <button className="link" style={{ justifySelf: 'start' }} onClick={() => setManual(true)}>No documents yet? Enter it by hand</button> :
      <form className="stack" onSubmit={async (e) => { e.preventDefault(); setErr(''); try { const r = await send('/api/tenders', { ...Object.fromEntries([...new FormData(e.currentTarget)].filter(([, v]) => v)), allowSimilar: similar }); router.push(`/tenders/${r.id}`); } catch (x: any) { setErr(x.message); if (/may already/.test(x.message)) setSimilar(true); } }}>
        <label>Title<input name="title" required minLength={3} /></label><label>Client<input name="client" /></label><label>Reference number<input name="reference" /></label><label>Closing date and time<input name="closing" placeholder="2027-01-20 14:00" /></label>
        <Fail text={err} /><div className="row"><button className="main">{similar ? 'Register anyway' : 'Register tender'}</button><button type="button" onClick={() => setManual(false)}>Cancel</button></div></form>}
  </section>;
}

const STATUS: Record<string, [string, string]> = { queued: ['Waiting', ''], processing: ['Reading…', 'info'], done: ['Done', 'good'], needs_review: ['Needs your help', 'warn'], failed: ['Failed', 'bad'] };
/** What a person can do when the system could not finish a file or an email alone. */
export const Settle = ({ i, tenders, settle }: { i: any; tenders: { id: string; code: string; title: string }[]; settle: (id: string, a: object) => void }) => ['needs_review', 'failed'].includes(i.status) ? <div className="row">
  {i.status === 'failed' && <button onClick={() => settle(i.id, { action: 'retry' })}>Try again</button>}
  {i.result?.some((r: any) => r.wrong) && <button onClick={() => settle(i.id, { action: 'confirm' })}>It does belong there</button>}
  {i.category && <select aria-label={`Tender for ${i.filename}`} defaultValue="" onChange={(e) => e.target.value && settle(i.id, { action: 'link', tenderId: e.target.value })}><option value="" disabled>Add to a tender…</option>{tenders.map((t) => <option key={t.id} value={t.id}>{t.code} {t.title}</option>)}</select>}
  {i.category && i.result.some((r: any) => r.outcome === 'needs_review') && <button onClick={() => settle(i.id, { action: 'create' })}>Register as new</button>}
  <button onClick={() => settle(i.id, { action: 'dismiss' })}>Dismiss</button></div> : null;
export function Inbox({ items, tenders }: { items: any[]; tenders: { id: string; code: string; title: string }[] }) {
  const router = useRouter(), [err, setErr] = useState('');
  const running = items.some((i) => ['queued', 'processing'].includes(i.status));
  useEffect(() => { if (!running) return; const t = setInterval(() => router.refresh(), 2000); return () => clearInterval(t); }, [running, router]);
  const settle = (id: string, a: object) => send(`/api/intake/${id}`, a).then(() => { setErr(''); router.refresh(); }, (e) => setErr(e.message));
  if (!items.length) return null;
  return <section className="card" aria-live="polite"><h2>Recently added files</h2><Fail text={err} /><ul className="list">{items.map((i) => <li key={i.id} className="stack">
    <div className="row between" style={{ flexWrap: 'nowrap', alignItems: 'start' }}><strong style={{ overflowWrap: 'anywhere' }}>{i.filename}</strong><span className={`tag ${STATUS[i.status][1]}`}>{STATUS[i.status][0]}</span></div>
    {i.category && <span className="small soft">{CATEGORIES[i.category as keyof typeof CATEGORIES]}. Read by: {plain(i.provider)}</span>}
    {i.result.map((r: any, n: number) => <span key={n} className="small">{r.note} {r.tenderId && <Link href={`/tenders/${r.tenderId}`}>Open</Link>}</span>)}
    {i.error && <span className="small">{plain(i.error)}</span>}{i.category === 'admin' && <span className="small">No tender was created.</span>}
    <Settle i={i} tenders={tenders} settle={settle} />
  </li>)}</ul></section>;
}
