import { AsyncLocalStorage } from 'node:async_hooks';
import { cache } from 'react';
import pg from 'pg';

pg.types.setTypeParser(1700, Number); // numeric
pg.types.setTypeParser(1082, (v) => v); // date: keep as YYYY-MM-DD, never shift by timezone

// One pool per process. Kept on globalThis because Next.js may load this module more than once.
const g = globalThis as typeof globalThis & { __pool?: pg.Pool };
export function pool() {
  if (!g.__pool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set. Run "npm run setup" first.');
    g.__pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
    g.__pool.on('error', (e) => console.error('[db] idle client error', e.message));
  }
  return g.__pool;
}

export type Db = Pick<pg.PoolClient, 'query'>;
export type Row = Record<string, any>;

/**
 * Who is asking. With a person, every query runs as the role tender_app, and row level security in the database
 * hides the tenders this person may not see. Without a person (sign-in, background work, scripts) all rows are visible.
 */
export type Asking = { id: string; confidential: boolean };
const g2 = globalThis as typeof globalThis & { __asking?: AsyncLocalStorage<Asking | 'system'> };
const asking = (g2.__asking ??= new AsyncLocalStorage<Asking | 'system'>());
/** Pages cannot be wrapped in a function, so React keeps the person for the length of one page. */
const page = cache((): { who?: Asking } => ({}));
export const asUser = <T>(who: Asking, fn: () => Promise<T>) => asking.run(who, fn);
export const setPageUser = (who: Asking) => { page().who = who; };
/** For work that needs all tenders: background jobs, the check for duplicates, and totals. Never return its rows to a person unchecked. */
export const asSystem = <T>(fn: () => Promise<T>) => asking.run('system', fn);
const person = () => { const w = asking.getStore() ?? page().who; return w && w !== 'system' ? w : null; };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** "local" ends with the transaction, so a pooled connection never carries the rights of one person to the next. */
function begin(who: Asking | null) {
  if (!who) return 'begin';
  if (!UUID.test(who.id)) throw new Error('The user id is not valid.');
  return `begin; set local role tender_app; set local app.user_id = '${who.id}'; set local app.see_confidential = '${who.confidential ? 'yes' : 'no'}'`;
}
async function inside<T>(who: Asking | null, fn: (db: Db) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query(begin(who));
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
/** Inside a transaction of a person: all rows for one step, then the rights of the person again. */
export async function allRows<T>(db: Db | undefined, fn: () => Promise<T>): Promise<T> {
  if (!db) return asSystem(fn);
  if (!person()) return fn();
  await db.query('set local role none');
  const r = await fn();
  await db.query('set local role tender_app');
  return r;
}

/** For a change that can take the tender away from the person who makes it. Call it after the rights were checked. */
export const ownerRights = async (db: Db) => { if (person()) await db.query('set local role none'); };

export async function q<T = Row>(sql: string, params: unknown[] = [], db?: Db): Promise<T[]> {
  const run = async (c: Db) => (await c.query(sql, params as any[])).rows as T[];
  if (db) return run(db);
  const who = person();
  return who ? inside(who, run) : run(pool());
}
export async function one<T = Row>(sql: string, params: unknown[] = [], db?: Db): Promise<T | undefined> {
  return (await q<T>(sql, params, db))[0];
}
/** Everything inside fn is saved together or not at all. */
export const tx = <T>(fn: (db: Db) => Promise<T>): Promise<T> => inside(person(), fn);
