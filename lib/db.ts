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

export async function q<T = Row>(sql: string, params: unknown[] = [], db?: Db): Promise<T[]> {
  return (await (db ?? pool()).query(sql, params as any[])).rows as T[];
}
export async function one<T = Row>(sql: string, params: unknown[] = [], db?: Db): Promise<T | undefined> {
  return (await q<T>(sql, params, db))[0];
}
/** Everything inside fn is saved together or not at all. */
export async function tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query('begin');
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
