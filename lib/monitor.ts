import { asSystem, one, q, tx } from './db';
import { dailyBackup } from './backup';
import { logError } from './errorlog';
import { getSettings } from './settings';
import { readChecks } from './system';
import { teams, type Line } from './teams';

/** Runs every minute: writes down when a problem starts and ends, and tells the channel. */
export const watchSystem = () => asSystem(async () => {
  const s = await getSettings(), checks = await readChecks(), wrong = checks.filter((c) => c.state === 'warn' || c.state === 'bad');
  await tx(async (db) => {
    if (!(await one('select pg_try_advisory_xact_lock(7004) as ok', [], db))!.ok) return;
    for (const c of wrong) await q(`insert into problems (name, state, text) values ($1,$2,$3) on conflict (name) where ended_at is null do update set state = excluded.state, text = excluded.text`, [c.name, c.state, c.text], db);
    await q('update problems set ended_at = now() where ended_at is null and name <> all($1::text[])', [wrong.map((c) => c.name)], db);
    await q(`delete from app_errors where last_at < now() - interval '30 days'`, [], db);
    await q(`delete from sign_ins where created_at < now() - interval '90 days'`, [], db);
    await q(`delete from problems where ended_at < now() - interval '180 days'`, [], db);
  });
  if (s.alerts.enabled) await tell();
  if (s.alerts.dailyBackup) await dailyBackup();
});

/** Only real problems are announced, and only when they last longer than a minute. The end is announced too. */
async function tell() {
  await tx(async (db) => {
    if (!(await one('select pg_try_advisory_xact_lock(7005) as ok', [], db))!.ok) return;
    const start = await q(`select * from problems where state = 'bad' and ended_at is null and told_at is null and started_at < now() - interval '50 seconds' order by started_at`, [], db);
    const end = await q('select * from problems where told_at is not null and ended_at is not null and told_end_at is null order by ended_at', [], db);
    if (!start.length && !end.length) return;
    const lines: Line[] = [...start.map((p) => ({ title: p.name, text: p.text, people: 'Administrators', path: '/system', urgent: true })), ...end.map((p) => ({ title: p.name, text: 'Working again.', people: 'Administrators', path: '/system', urgent: false }))];
    try { await teams().send(lines, start.length ? 'Tender Buddy has a problem' : 'A problem is solved'); } catch (e) { await logError('background', 'alerts', e); return; }
    await q('update problems set told_at = now() where id = any($1)', [start.map((p) => p.id)], db);
    await q('update problems set told_end_at = now() where id = any($1)', [end.map((p) => p.id)], db);
  });
}
export const openProblems = () => asSystem(async () => (await one('select count(*)::int as n from problems where ended_at is null'))!.n as number);
