'use client';
import { useEffect, useRef, useState } from 'react';
import { recTone } from '@/lib/tone';
import { Fail, send } from './ui';

/** What would turn the advice into Go. A person can untick a step to see what it is worth. */
export function PathToGo({ tenderId, stamp }: { tenderId: string; stamp: string }) {
  const [p, setP] = useState<any>(null), [off, setOff] = useState<string[]>([]), [err, setErr] = useState(''), turn = useRef(0);
  const load = async (without: string[], steps?: any[]) => {
    const n = ++turn.current;
    try { const x = await send(`/api/tenders/${tenderId}/path${steps ? `?with=${steps.filter((s) => !without.includes(s.id)).map((s) => s.id).join(',')}` : ''}`, undefined, 'GET'); if (n === turn.current) { setP(x); setErr(''); } } catch (e: any) { if (n === turn.current) setErr(e.message); }
  };
  useEffect(() => { setOff([]); load([]); }, [tenderId, stamp]);
  if (err) return <Fail text={err} />;
  if (!p || p.state === 'none' || p.state === 'go') return null;
  if (p.state === 'late') return <section className="card"><h2>Path to Go</h2><p>The closing date has passed, so Go is no longer possible.</p></section>;
  const flip = (id: string) => { const next = off.includes(id) ? off.filter((x) => x !== id) : [...off, id]; setOff(next); load(next, p.steps); };
  const Mark = ({ l, r }: { l: string; r: any }) => <div><span className="small soft">{l}</span><span className="row" style={{ gap: 10 }}><strong>{r.score ?? '–'}</strong><span className={`tag ${recTone(r.advice)}`}>{r.advice}</span></span></div>;
  return <section className="card" aria-label="Path to Go"><div><h2>Path to Go</h2><p className="soft">{p.state === 'open' ? `${p.steps.length === 1 ? 'One change' : `These ${p.steps.length} changes`} would turn the advice into Go.` : `Go is not in reach. ${p.why}`}</p></div>
    <div className="versus" aria-live="polite"><Mark l="Now" r={p.now} />{p.steps.length > 0 && <Mark l="With the ticked changes" r={p.then} />}</div>
    {p.steps.length > 0 && <ul className="list path-list">{p.steps.map((x: any) => <li key={x.id}><label className="check"><input type="checkbox" checked={!off.includes(x.id)} onChange={() => flip(x.id)} /><span><strong>{x.title}</strong><span className="small">{x.kind === 'criterion' ? `Score from ${x.from === 'Not judged' ? 'not judged' : x.from} to ${x.to}. ` : `${x.from}. `}<span className="soft">{x.how}</span></span></span></label></li>)}</ul>}
    <p className="small soft">Go starts at {p.goAt}. This is a calculation without AI. It changes nothing: the real advice changes when the facts change.</p></section>;
}
