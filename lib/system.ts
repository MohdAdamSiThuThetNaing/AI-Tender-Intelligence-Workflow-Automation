import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { audit } from './audit';
import { visibility, type User } from './auth';
import { lastBackup } from './backup';
import { spending } from './budget';
import { asSystem, one, q, type Row } from './db';
import { conflict } from './errors';
import { beat, enqueue, type JobType } from './jobs';
import { plain } from './label';
import { mail } from './mail';
import { getSettings } from './settings';
import { teams } from './teams';

export type Check = { name: string; state: 'ok' | 'warn' | 'bad' | 'off'; text: string };
const WORK: Record<string, string> = { intake: 'Reading a file', assess: 'Assessment', sync: 'Folder', handover: 'Handover' };
/** Tables with tender data. The database hides rows of a tender that a person may not see. */
export const PROTECTED = ['tenders', 'requirements', 'assessments', 'decisions', 'changes', 'packages', 'submissions', 'outcomes', 'reminders', 'addenda', 'answer_feedback', 'documents', 'chunks', 'intakes', 'mails', 'agent_runs', 'audit_log'];
export const unprotected = async () => (await q(`select x from unnest($1::text[]) x where not exists (select 1 from pg_class c join pg_policy p on p.polrelid = c.oid where c.oid = to_regclass(x) and c.relrowsecurity)`, [PROTECTED])).map((r) => r.x as string);
/** A failed job counts only while no later job has done the same work. */
const FAILED = `j.status = 'failed' and not exists (select 1 from jobs k where k.dedupe_key = j.dedupe_key and k.id > j.id)`;

/** System health counts all work. Titles of tenders that this person may not see are replaced below. */
export const systemPage = (user: User) => asSystem(() => health(user));
/** Every part of the app in one list. The page shows it, and the monitor writes down each change. */
export async function readChecks(): Promise<Check[]> {
  const s = await getSettings(), start = Date.now(), checks: Check[] = [];
  const db = (await one('select pg_database_size(current_database())::float as size'))!, ms = Date.now() - start;
  checks.push({ name: 'Database', state: ms > 1000 ? 'warn' : 'ok', text: `Answers in ${ms} ms. ${Math.max(1, Math.round(db.size / 1_048_576))} MB in use.` });
  const have = new Set((await q('select name from schema_migrations')).map((r) => r.name)), files = (await readdir(join(process.cwd(), 'migrations')).catch(() => [])).filter((f) => f.endsWith('.sql') && !have.has(f));
  checks.push({ name: 'Database version', state: files.length ? 'bad' : 'ok', text: files.length ? `Not applied yet: ${files.join(', ')}. Run npm run db:migrate.` : 'Up to date.' });
  const open = await unprotected();
  checks.push({ name: 'Row level security', state: open.length ? 'bad' : 'ok', text: open.length ? `Not active for: ${open.join(', ')}.` : 'The database checks who may see each tender.' });
  const late = beat() === null ? null : Math.round((Date.now() - beat()!) / 1000);
  checks.push({ name: 'Background work', state: late === null || late > 30 ? 'bad' : 'ok', text: late === null ? 'The worker has not started. Restart the app.' : late > 30 ? `The last sign of life was ${late} seconds ago.` : 'Running.' });
  const w = (await one(`select count(*) filter (where status = 'queued')::int as waiting, count(*) filter (where status = 'running')::int as running, extract(epoch from now() - min(run_at) filter (where status = 'queued' and run_at <= now()))::int as oldest from jobs`))!;
  checks.push({ name: 'Queue', state: w.oldest > 600 ? 'warn' : 'ok', text: `${w.waiting} waiting, ${w.running} running.${w.oldest > 600 ? ` The oldest has waited for ${Math.round(w.oldest / 60)} minutes. Check whether an agent is paused or the AI budget is used up.` : ''}` });
  const runs = (await one(`select count(*)::int as n, count(*) filter (where status = 'failed')::int as failed, (array_agg(error order by started_at desc) filter (where status = 'failed'))[1] as error from agent_runs where started_at > now() - interval '24 hours'`))!, isAi = !!process.env.GEMINI_API_KEY;
  checks.push({ name: 'AI service', state: !isAi ? 'off' : runs.failed ? (runs.failed * 2 > runs.n ? 'bad' : 'warn') : 'ok', text: !isAi ? 'Off. The fixed rules are used.' : runs.failed ? `${runs.failed} of ${runs.n} runs failed in the last 24 hours. Latest: ${plain(runs.error)}` : `${runs.n} runs in the last 24 hours, none failed.` });
  const m = mail(), box = m.provider && (await one('select last_ok_at, last_error, failures from mailboxes where provider = $1 and mailbox = $2', [m.provider.id, m.provider.mailbox]));
  checks.push({ name: 'Mailbox', state: !m.provider ? 'warn' : box?.failures ? 'bad' : m.provider.simulated ? 'off' : 'ok', text: !m.provider ? 'The setup is not complete. See the Inbox.' : box?.failures ? plain(box.last_error) : m.provider.simulated ? 'Simulated. No real mailbox is connected.' : 'Connected.' });
  const sync = (await one(`select count(*)::int as n from tenders where sync_status = 'failed'`))!.n;
  checks.push({ name: 'Document library', state: sync ? 'bad' : 'off', text: sync ? `The folder of ${sync} tender${sync === 1 ? '' : 's'} is not up to date.` : 'Simulated SharePoint. All folders are up to date.' });
  const c = teams(), rem = (await one(`select count(*)::int as n from reminders where status = 'failed' and created_at > now() - interval '7 days'`))!.n;
  checks.push({ name: 'Reminders', state: !s.reminders.enabled ? 'off' : rem ? 'bad' : c.simulated ? 'off' : 'ok', text: !s.reminders.enabled ? 'Turned off in Settings.' : rem ? `${rem} could not be sent in the last 7 days.` : c.simulated ? 'Simulated channel. Nothing leaves this app.' : `Sent to ${c.name}.` });
  const spent = await spending();
  if (isAi && spent.share !== null) checks.push({ name: 'AI budget', state: spent.over ? 'bad' : spent.share >= 0.8 ? 'warn' : 'ok', text: spent.over ? 'Used up. The agents have stopped until the limit is raised or the next month starts.' : `${Math.round(spent.share * 100)}% of this month is used.` });
  const errors = (await one(`select coalesce(sum(count), 0)::int as n, count(*)::int as kinds from app_errors where fixed_at is null and last_at > now() - interval '24 hours'`))!;
  checks.push({ name: 'Errors', state: !errors.kinds ? 'ok' : errors.n >= 20 ? 'bad' : 'warn', text: errors.kinds ? `${errors.kinds} kind${errors.kinds === 1 ? '' : 's'} of error in the last 24 hours. See the tab Errors.` : 'None in the last 24 hours.' });
  const tried = (await one(`select coalesce(max(n), 0)::int as most, coalesce(sum(n), 0)::int as total from (select count(*) as n from sign_ins where result in ('wrong','blocked') and created_at > now() - interval '1 hour' group by user_id) x`))!;
  checks.push({ name: 'Sign-in', state: tried.total >= 30 ? 'bad' : tried.most >= 5 ? 'warn' : 'ok', text: tried.most >= 5 || tried.total >= 30 ? `${tried.total} failed attempts in the last hour. See the tab Sign-in.` : 'No unusual attempts in the last hour.' });
  const b = await lastBackup(), old = b.good ? (Date.now() - +b.good.finished_at) / 86_400_000 : null, tooOld = s.alerts.dailyBackup ? 2 : 7;
  checks.push({ name: 'Backup', state: b.latest?.status === 'failed' ? 'bad' : old === null || old > tooOld ? 'warn' : 'ok', text: b.latest?.status === 'failed' ? `The last backup failed. ${b.latest.error}` : old === null ? 'No backup has been made yet.' : old < 1 ? 'The last backup is less than a day old.' : `The last backup is ${Math.floor(old)} day${Math.floor(old) === 1 ? '' : 's'} old.` });
  return checks;
}
async function health(user: User) {
  const s = await getSettings(), v = await visibility(user), checks = await readChecks(), isAi = !!process.env.GEMINI_API_KEY;
  const failed = await q(`select j.id, j.type, j.last_error, j.created_at, coalesce(t.id, null) as tender_id, t.code, t.title, i.filename, (t.id is not null and (${v.sql}) is not true) as hidden
    from jobs j left join packages p on j.type = 'handover' and p.id::text = j.payload->>'id' left join intakes i on j.type = 'intake' and i.id::text = j.payload->>'id'
    left join tenders t on t.id::text = case when j.type in ('assess','sync') then j.payload->>'id' when j.type = 'handover' then p.tender_id::text else i.target_tender_id::text end where ${FAILED} order by j.id desc limit 50`, [v.param]);
  const month = await q(`select agent, sum(tokens_in)::float as i, sum(tokens_out)::float as o, count(*)::int as n from agent_runs where started_at >= date_trunc('month', now() at time zone $1) at time zone $1 group by agent`, [s.general.defaultTimezone]);
  return { checks, isAi, alerts: s.alerts, channel: teams().simulated ? null : teams().name, backup: await lastBackup(), budget: s.budget, spent: await spending(), month: month.map((r) => ({ agent: r.agent, runs: r.n, tokens: r.i + r.o, cost: (r.i * s.budget.inputPrice + r.o * s.budget.outputPrice) / 1_000_000 })),
    failed: failed.map((r: Row) => ({ id: String(r.id), work: WORK[r.type] ?? r.type, about: r.hidden ? 'A confidential tender' : r.code ? `${r.code} ${r.title}` : r.filename ?? 'Unknown', tenderId: r.hidden ? null : r.tender_id, error: plain(r.last_error), at: r.created_at })) };
}
/** Starts failed work again. Without an id, all of it. */
export const retryJobs = (user: User, id?: string) => asSystem(() => retry(user, id));
async function retry(user: User, id?: string) {
  const { tx } = await import('./db');
  return tx(async (db) => {
    const rows = await q(`select j.id, j.type, j.payload from jobs j where ${FAILED} and ($1::bigint is null or j.id = $1) for update`, [id ?? null], db);
    if (!rows.length) throw conflict('This work was already started again or is done.');
    for (const j of rows) {
      if (j.type === 'intake') await q(`update intakes set status = 'queued', error = null, updated_at = now() where id::text = $1 and status in ('failed','processing')`, [j.payload.id], db);
      if (j.type === 'handover') await q(`update packages set delivery_status = 'pending' where id::text = $1 and delivery_status = 'failed'`, [j.payload.id], db);
      await enqueue(db, j.type as JobType, j.payload.id);
    }
    await audit(db, user, 'Failed work started again', { detail: { count: rows.length } });
    return { count: rows.length };
  });
}
