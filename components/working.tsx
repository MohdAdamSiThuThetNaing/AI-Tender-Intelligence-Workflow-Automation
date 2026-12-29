'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { plain } from '@/lib/label';
import { recTone } from '@/lib/tone';
import type { Work } from '@/lib/progress';

const STEPS = ['File received', 'Reading the document', 'Comparing with our profile', 'Ready for a decision'];
const NOW = { waiting: 1, reading: 1, assessing: 2, failed: 2, ready: 4 };
const SAY = { waiting: 'Waiting for its turn', reading: 'Finding the client, dates and requirements', assessing: 'Checking the requirements and working out the advice', failed: 'The assessment failed', ready: 'Ready for a decision' };
const span = (s: number) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`);

/** Loads the page again every 2 seconds, only while something is running. */
export function Refresh({ on }: { on: boolean }) {
  const router = useRouter();
  useEffect(() => { if (!on) return; const i = setInterval(() => { if (!document.hidden) router.refresh(); }, 2000); return () => clearInterval(i); }, [on, router]);
  return null;
}
/** Counts on from the seconds that the server measured, so a wrong clock on this computer does not matter. */
function Clock({ seconds, usual }: { seconds: number; usual: number | null }) {
  const [s, setS] = useState(seconds);
  useEffect(() => { setS(seconds); const from = Date.now(), i = setInterval(() => setS(seconds + Math.round((Date.now() - from) / 1000)), 1000); return () => clearInterval(i); }, [seconds]);
  return <span className="small soft clock">{span(s)}{usual ? `, usually about ${span(usual)}` : ''}</span>;
}
/** The steps of one new file. Every step shows what the system really does now. */
export function Progress({ w, title, children }: { w: Omit<Work, 'id' | 'name' | 'tenders'>; title: string; children?: React.ReactNode }) {
  const at = NOW[w.at], stop = w.paused || w.at === 'failed', run = !stop && w.at !== 'ready';
  return <div className={`work ${run ? 'run' : ''} ${w.at === 'ready' ? 'ok' : ''}`}>
    <div className="row between"><strong className="work-name">{title}</strong>{run && <Clock seconds={w.seconds} usual={w.usual} />}</div>
    <ol className="work-steps">{STEPS.map((s, i) => <li key={s} className={i < at ? 'past' : i === at ? (stop ? 'stop' : 'now') : ''} aria-current={i === at ? 'step' : undefined}><i aria-hidden="true" />{s}{i < at && <span className="sr"> (done)</span>}</li>)}</ol>
    <p className="small" role="status">{w.paused ? 'This agent is paused, or the AI budget is used up. An administrator can change this. Nothing is lost.' : SAY[w.at]}{!w.paused && w.note && `. ${plain(w.note)}${w.at === 'failed' ? '' : ' The system tries again by itself.'}`}</p>{children}</div>;
}
export function Working({ items }: { items: Work[] }) {
  const running = items.some((w) => !w.paused && ['waiting', 'reading', 'assessing'].includes(w.at));
  if (!items.length) return null;
  return <section className="card"><Refresh on={running} /><h2>{running ? 'Working on new files' : 'New files'}</h2>{items.map((w) => <Progress key={w.id} w={w} title={w.name}>
    {w.tenders.length > 0 && <ul className="work-out">{w.tenders.map((t) => <li key={t.id}><Link href={`/tenders/${t.id}`}>{t.title}</Link>{w.at === 'ready' && t.recommendation && <span className={`tag ${recTone(t.recommendation)}`}>AI advice: {t.recommendation}</span>}</li>)}</ul>}</Progress>)}</section>;
}
