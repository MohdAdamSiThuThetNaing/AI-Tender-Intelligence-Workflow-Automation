import { pausedJobs } from './agents/run';
import { asSystem, one, q, type Db } from './db';
import { logError } from './errorlog';

/** An error of background work: on the screen of the server, and for the administrator under System health. */
const report = (where: string) => (e: any) => { console.error(`[${where}]`, e.message); void logError('background', where, e); };

export type JobType = 'intake' | 'assess' | 'sync' | 'handover';

/** Queues work. Call it inside the same transaction as the change that needs it, so neither can get lost. */
export async function enqueue(db: Db | undefined, type: JobType, id: string) {
  await q(`insert into jobs (type, payload, dedupe_key) values ($1, $2, $3)
    on conflict (dedupe_key) where status = 'queued' do update set run_at = now(), attempts = 0`, [type, JSON.stringify({ id }), `${type}:${id}`], db);
  if (type === 'sync') await q(`update tenders set sync_status = 'pending' where id = $1`, [id], db);
}

async function handler(type: JobType, id: string) {
  if (type === 'intake') return (await import('./intake')).processIntake(id);
  if (type === 'assess') return (await import('./assess')).assessTender(id);
  if (type === 'sync') return (await import('./sync')).syncTender(id);
  if (type === 'handover') return (await import('./handover')).deliverPackage(id);
}

/** Takes one job at a time. SKIP LOCKED lets several workers run without taking the same job. */
async function next() {
  const paused = await pausedJobs();
  return one(`update jobs set status = 'running', attempts = attempts + 1, locked_at = now() where id = (
    select id from jobs where type <> all($1::text[]) and ((status = 'queued' and run_at <= now()) or (status = 'running' and locked_at < now() - interval '10 minutes'))
    order by run_at, id for update skip locked limit 1) returning *`, [paused]);
}

export const runJobs = (max = 100) => asSystem(() => work(max));
async function work(max: number) {
  let n = 0;
  for (let job; n < max && (job = await next()); n++) {
    try {
      await handler(job.type, job.payload.id);
      await q(`update jobs set status = 'done', last_error = null where id = $1`, [job.id]);
    } catch (e: any) {
      const giveUp = job.attempts >= job.max_attempts;
      console.error(`[jobs] ${job.type} ${job.payload.id} attempt ${job.attempts} failed: ${e.message}`);
      if (giveUp) {
        await q(`update jobs set status = 'failed', last_error = $2 where id = $1`, [job.id, e.message]);
        if (job.type === 'intake') await q(`update intakes set status = 'failed', error = $2, updated_at = now() where id = $1`, [job.payload.id, e.message]);
        if (job.type === 'handover') await q(`update packages set delivery_status = 'failed' where id = $1`, [job.payload.id]);
      } else {
        // If the same work was queued again meanwhile, the newer job replaces this retry.
        await q(`update jobs set status = case when exists (select 1 from jobs j where j.dedupe_key = $3 and j.status = 'queued') then 'done' else 'queued' end,
          run_at = now() + make_interval(secs => $4), last_error = $2 where id = $1`, [job.id, e.message, job.dedupe_key, 5 * 3 ** (job.attempts - 1)]);
      }
    }
  }
  return n;
}

const g = globalThis as typeof globalThis & { __worker?: NodeJS.Timeout; __busy?: boolean; __watcher?: NodeJS.Timeout; __mail?: boolean; __reminders?: NodeJS.Timeout; __improver?: NodeJS.Timeout; __improving?: boolean; __monitor?: NodeJS.Timeout; __beat?: number };
/** The last moment at which the worker looked for work. */
export const beat = () => g.__beat ?? null;
export function kick() {
  if (process.env.JOBS === 'manual') return;
  g.__beat = Date.now();
  if (g.__busy) return;
  g.__busy = true;
  runJobs().catch(report('jobs')).finally(() => { g.__busy = false; });
}
/** The tender watcher. It asks every 3 seconds whether it is time to check the mailbox, and then reads what it found. */
export function watchMail() {
  if (process.env.JOBS === 'manual' || g.__mail) return;
  g.__mail = true;
  import('./mail/watch').then((m) => m.checkMail()).then((n) => { if (n) kick(); }).catch(report('mail')).finally(() => { g.__mail = false; });
}
export function startWorker() { if (!g.__worker) g.__worker = setInterval(kick, 2000); if (!g.__watcher) g.__watcher = setInterval(watchMail, 3000);
  if (!g.__reminders) g.__reminders = setInterval(remind, 60_000);
  if (!g.__monitor) g.__monitor = setInterval(monitor, 60_000);
  if (!g.__improver) g.__improver = setInterval(() => startImprovements(true), 5 * 60_000); }
/** The Improvement Agent works beside the queue, so reading a tender never waits for it. */
export function startImprovements(look = false) {
  if (process.env.JOBS === 'manual' || g.__improving) return;
  g.__improving = true;
  import('./improve').then(async (m) => { if (look) await m.lookForWork(); await m.runImprovements(); }).catch(report('improve')).finally(() => { g.__improving = false; });
}
/** Looks once a minute for decisions and dates that need a reminder. */
function remind() { if (process.env.JOBS !== 'manual') import('./remind').then((m) => m.checkReminders()).catch(report('reminders')); }
/** Looks once a minute whether a part of the app has a problem. */
function monitor() { if (process.env.JOBS !== 'manual') import('./monitor').then((m) => m.watchSystem()).catch(report('monitor')); }
