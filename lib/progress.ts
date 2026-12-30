import { isPaused } from './agents/run';
import { asSystem, q, type Row } from './db';

export type Work = { id: string; name: string; at: 'waiting' | 'reading' | 'assessing' | 'ready' | 'failed'; seconds: number; usual: number | null; note: string | null; paused: boolean; tenders: { id: string; title: string; recommendation: string | null }[] };

/** The usual time of an agent: the middle value of its last 20 finished runs. Fewer than 3 runs say nothing. */
export async function usualTime(agent: 'watcher' | 'analyst') {
  const r = (await asSystem(() => q(`select extract(epoch from finished_at - started_at)::float as s from agent_runs where agent = $1 and status = 'done' and not test order by started_at desc limit 20`, [agent]))).map((x) => x.s).sort((a, b) => a - b);
  return r.length < 3 ? null : Math.max(1, Math.round(r[Math.floor(r.length / 2)]));
}

/** Where each new file is now, from the real state of the queue. The rows come from a list that this user may see. */
export async function progress(intakes: Row[]): Promise<Work[]> {
  const rows = intakes.filter((i) => ['queued', 'processing'].includes(i.status) || (i.status === 'done' && Date.now() - +i.updated_at < 15 * 60_000 && i.result.some((r: Row) => r.tenderId && ['created', 'updated'].includes(r.outcome))));
  if (!rows.length) return [];
  const ids = [...new Set(rows.flatMap((i) => i.result.map((r: Row) => r.tenderId).filter(Boolean)))];
  const [tenders, jobs, watcher, analyst, readTime, judgeTime] = await Promise.all([
    q('select id, title, stage, recommendation from tenders where id = any($1::uuid[])', [ids]),
    q(`select distinct on (type, payload->>'id') type, payload->>'id' as id, status, last_error from jobs where type in ('intake','assess') and payload->>'id' = any($1::text[]) order by type, payload->>'id', jobs.id desc`, [[...ids, ...rows.map((i) => i.id)]]),
    isPaused('watcher'), isPaused('analyst'), usualTime('watcher'), usualTime('analyst'),
  ]);
  const job = (type: string, id: string) => jobs.find((j) => j.type === type && j.id === id);
  const live = (j?: Row) => !!j && ['queued', 'running'].includes(j.status);
  return rows.flatMap((i): Work[] => {
    const since = Math.max(0, Math.round((Date.now() - +i.updated_at) / 1000)), base = { id: i.id, name: i.filename, seconds: since };
    if (i.status !== 'done') { const j = job('intake', i.id); return [{ ...base, at: i.status === 'queued' ? 'waiting' : 'reading', usual: readTime, note: j?.status === 'queued' ? j.last_error : null, paused: watcher, tenders: [] }]; }
    const mine = tenders.filter((t) => i.result.some((r: Row) => r.tenderId === t.id)), list = mine.map(({ id, title, recommendation }) => ({ id, title, recommendation }));
    const open = mine.map((t) => job('assess', t.id)).filter(live), failed = mine.map((t) => job('assess', t.id)).find((j) => j?.status === 'failed');
    if (open.length) return [{ ...base, at: 'assessing', usual: judgeTime && judgeTime * open.length, note: open.find((j) => j!.status === 'queued' && j!.last_error)?.last_error ?? null, paused: analyst, tenders: list }];
    if (failed) return [{ ...base, at: 'failed', usual: null, note: failed.last_error, paused: false, tenders: list }];
    return since < 180 ? [{ ...base, at: 'ready', usual: null, note: null, paused: false, tenders: list }] : [];
  });
}
