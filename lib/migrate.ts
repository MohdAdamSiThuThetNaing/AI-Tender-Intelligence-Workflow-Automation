import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { one, q, tx } from './db';

/** Applies each new file in migrations/ once, in order, each in its own transaction. */
export async function migrate(dir = join(process.cwd(), 'migrations')) {
  await q('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
  const done = new Set((await q('select name from schema_migrations')).map((r) => r.name));
  const applied: string[] = [];
  for (const f of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(f)) continue;
    const sql = await readFile(join(dir, f), 'utf8');
    await tx(async (db) => { await db.query(sql); await q('insert into schema_migrations (name) values ($1)', [f], db); });
    applied.push(f);
  }
  // New tables too. People's work runs as tender_app, which may use the tables but owns none of them. See 0009.
  if (await one(`select 1 from pg_roles where rolname = 'tender_app'`)) {
    await q('grant usage on schema public to tender_app');
    await q('grant select, insert, update, delete on all tables in schema public to tender_app');
    await q('grant usage on all sequences in schema public to tender_app');
    await q('revoke update, delete on audit_log from tender_app');
    await q('revoke insert, update, delete on schema_migrations from tender_app');
  }
  return applied;
}
