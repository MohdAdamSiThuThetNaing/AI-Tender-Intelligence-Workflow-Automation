import { execFile } from 'node:child_process';
import { chmod, mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { audit } from './audit';
import type { User } from './auth';
import { asSystem, one, q } from './db';
import { conflict } from './errors';
import { clean } from './errorlog';

const run = promisify(execFile), KEEP = 14;
/** Outside the project folder, so a backup can never be committed by mistake. */
export const backupDir = () => process.env.BACKUP_DIR?.trim() || join(/* turbopackIgnore: true */ homedir(), 'tender-buddy-backups');

/** pg_dump must not be older than the server. Several versions are often installed next to each other. */
async function tools(major: number) {
  const dirs = [process.env.PG_BIN?.trim(), '', `/opt/homebrew/opt/postgresql@${major}/bin`, `/usr/local/opt/postgresql@${major}/bin`, `/Library/PostgreSQL/${major}/bin`, `/Applications/Postgres.app/Contents/Versions/${major}/bin`, '/Applications/Postgres.app/Contents/Versions/latest/bin', '/opt/homebrew/opt/libpq/bin', '/usr/local/opt/libpq/bin', `/usr/lib/postgresql/${major}/bin`];
  let old = 0;
  for (const d of dirs) {
    if (d === undefined) continue;
    const dump = d ? `${d}/pg_dump` : 'pg_dump', v = await run(dump, ['--version']).then((r) => Number(r.stdout.match(/(\d+)(?:\.\d+)?/)?.[1]), () => 0);
    if (v >= major) return { dump, restore: d ? `${d}/pg_restore` : 'pg_restore' };
    old = Math.max(old, v);
  }
  throw new Error(old ? `pg_dump ${old} is older than the database (${major}). Install the PostgreSQL ${major} tools, or set PG_BIN to their folder.` : `pg_dump was not found. Install the PostgreSQL ${major} tools, or set PG_BIN to their folder.`);
}
/** The password goes through the environment, because everybody on the computer can read the command line. */
function access() {
  const u = new URL(process.env.DATABASE_URL!), e = decodeURIComponent, x = u.searchParams;
  return { ...process.env, PGHOST: x.get('host') || u.hostname || 'localhost', PGPORT: u.port || '5432', PGDATABASE: e(u.pathname.slice(1)), ...(u.username ? { PGUSER: e(u.username) } : {}), ...(u.password ? { PGPASSWORD: e(u.password) } : {}), ...(x.get('sslmode') ? { PGSSLMODE: x.get('sslmode')! } : {}) } as NodeJS.ProcessEnv;
}

async function write(id: string) {
  const dir = backupDir(), env = access(), major = Math.floor(Number((await one('show server_version_num'))!.server_version_num) / 10_000), t = await tools(major);
  await mkdir(/* turbopackIgnore: true */ dir, { recursive: true, mode: 0o700 });
  const name = `tender-buddy-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.dump`, path = join(/* turbopackIgnore: true */ dir, name), part = `${path}.part`;
  try {
    await run(t.dump, ['--format=custom', '--no-password', `--file=${part}`], { env, maxBuffer: 1e7 });
    await chmod(part, 0o600);
    // A file that cannot be read back is not a backup.
    const list = (await run(t.restore, ['--list', part], { maxBuffer: 1e8 })).stdout;
    for (const table of ['tenders', 'documents', 'users', 'audit_log']) if (!new RegExp(`TABLE DATA public ${table} `).test(list)) throw new Error(`The backup does not contain the table ${table}.`);
    await rename(part, path);
  } catch (e) { await rm(part, { force: true }); throw e; }
  await q(`update backups set status = 'done', finished_at = now(), file = $2, size = $3 where id = $1`, [id, path, (await stat(/* turbopackIgnore: true */ path)).size]);
  const mine = (await readdir(/* turbopackIgnore: true */ dir)).filter((f) => /^tender-buddy-[\d-]{19}\.dump$/.test(f)).sort();
  for (const f of mine.slice(0, -KEEP)) await rm(join(/* turbopackIgnore: true */ dir, f), { force: true });
}

/** Starts one backup. "done" ends when the file was written and checked. */
export async function startBackup(user: User | null) {
  return asSystem(async () => {
    await q(`update backups set status = 'failed', finished_at = now(), error = 'The app was stopped during the backup.' where status = 'running' and started_at < now() - interval '2 hours'`);
    const b = await one(`insert into backups (user_id) values ($1) on conflict do nothing returning id`, [user?.id ?? null]);
    if (!b) throw conflict('A backup is already running.');
    if (user) await audit(undefined, user, 'Backup started', {});
    const done = asSystem(() => write(b.id)).catch(async (e: any) => { await asSystem(() => q(`update backups set status = 'failed', finished_at = now(), error = $2 where id = $1`, [b.id, clean(String(e.stderr || e.message))])).catch(() => {}); });
    return { id: b.id as string, done };
  });
}
export const lastBackup = async () => ({ latest: (await one('select * from backups order by started_at desc limit 1')) ?? null, good: (await one(`select * from backups where status = 'done' order by started_at desc limit 1`)) ?? null, dir: backupDir(), keep: KEEP });
/** Once a day when it is turned on in System health. After a failure it waits an hour. */
export async function dailyBackup() {
  const x = (await one(`select max(started_at) filter (where status = 'done') < now() - interval '24 hours' or count(*) filter (where status = 'done') = 0 as due, coalesce(max(started_at) < now() - interval '1 hour', true) as calm from backups`))!;
  if (x.due && x.calm) await startBackup(null).catch(() => {});
}
