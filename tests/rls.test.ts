import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act, http, reset, tenderBy, upload } from './helpers';
import * as intake from '@/app/api/intake/route';
import * as settings from '@/app/api/settings/route';
import * as tenders from '@/app/api/tenders/route';
import { agentsOverview } from '@/lib/agents/overview';
import { asking } from '@/lib/auth';
import { asUser, one, pool, q, tx } from '@/lib/db';
import { buildSamples } from '@/lib/samples';
import { DEFAULTS } from '@/lib/settings';
import { PROTECTED, systemPage, unprotected } from '@/lib/system';

let S: Record<string, Buffer>, open: any, secret: any;
const pick = (n: string) => S[Object.keys(S).find((x) => x.startsWith(n))!];
const user = async (who: string) => (await one<any>('select id, email, name, role, portfolio, must_change as "mustChange" from users where email = $1', [`${who}@example.test`]))!;
const as = async <T>(who: string, fn: () => Promise<T>) => asUser(await asking(await user(who)), fn);
const count = async (table: string) => (await one(`select count(*)::int as n from ${table}`))!.n as number;
beforeAll(async () => { S = await buildSamples(); });
beforeEach(async () => {
  await reset();
  await upload({ 'a.pdf': pick('01') }); secret = await tenderBy('RSC-2027-014');
  open = (await http('coordinator', tenders.POST, { json: { title: 'Open library design', reference: 'OL-77' } })).data;
  await act('leader', secret.id, { action: 'pursuit', decision: 'pursue' });
  await act('coordinator', secret.id, { action: 'edit', fields: { location: 'Riverbend North' } });
  await act('coordinator', secret.id, { action: 'confidential', value: true });
});
afterAll(() => pool().end());

describe('row level security in the database', () => {
  it('is on for every table that belongs to a tender', async () => {
    expect(await unprotected()).toEqual([]);
    const linked = (await q(`select distinct table_name as t from information_schema.columns where table_schema = 'public' and column_name in ('tender_id','target_tender_id','tender_ids')`)).map((r) => r.t);
    expect(linked.filter((t) => !PROTECTED.includes(t))).toEqual([]);
  });
  it('hides a confidential tender and everything about it, also from a query without any filter', async () => {
    const tables = ['tenders', 'requirements', 'assessments', 'decisions', 'changes', 'documents', 'chunks', 'intakes', 'agent_runs', 'audit_log'];
    for (const t of tables) {
      const all = await count(t), pm = await as('pm', () => count(t)), executive = await as('executive', () => count(t));
      expect(executive, t).toBe(all); expect(pm, t).toBeLessThan(all);
    }
    expect((await as('pm', () => q('select id from tenders'))).map((r) => r.id)).toEqual([open.id]);
    expect(await as('pm', () => q('select 1 from documents where tender_id is null'))).toHaveLength(0); // the original upload
  });
  it('blocks changes to a hidden tender', async () => {
    expect(await as('pm', () => q(`update tenders set title = 'x' where id = $1 returning id`, [secret.id]))).toHaveLength(0);
    expect(await as('pm', () => q('delete from requirements where tender_id = $1 returning id', [secret.id]))).toHaveLength(0);
    await expect(as('pm', () => q(`insert into requirements (tender_id, text) values ($1, 'x')`, [secret.id]))).rejects.toThrow(/row-level security/);
    await expect(as('admin', () => q('delete from audit_log'))).rejects.toThrow(/permission denied/);
  });
  it('shows the tender to the responsible person, and only until somebody else is responsible', async () => {
    const pm = await user('pm'), reviewer = await user('reviewer');
    expect((await act('coordinator', secret.id, { action: 'assign', userId: pm.id })).status).toBe(200);
    expect(await as('pm', () => count('tenders'))).toBe(2);
    await act('coordinator', secret.id, { action: 'assign', userId: reviewer.id });
    expect(await as('pm', () => count('tenders'))).toBe(1); expect(await as('reviewer', () => count('tenders'))).toBe(2);
  });
  it('lets a person give a tender away and saves the change completely', async () => {
    await http('admin', settings.PUT, { method: 'PUT', json: { key: 'permissions', value: { ...DEFAULTS.permissions, 'tender.edit': ['tender_coordinator', 'project_manager'] } } });
    const pm = await user('pm'), reviewer = await user('reviewer');
    await act('coordinator', secret.id, { action: 'assign', userId: pm.id });
    const before = (await one('select version from tenders where id = $1', [secret.id]))!.version;
    expect((await act('pm', secret.id, { action: 'assign', userId: reviewer.id })).status).toBe(200);
    expect(await one('select version, responsible_id from tenders where id = $1', [secret.id])).toEqual({ version: before + 1, responsible_id: reviewer.id });
  });
  it('does not carry the rights of one person to the next', async () => {
    const seen = await Promise.all(Array.from({ length: 60 }, (_, i) => as(i % 2 ? 'pm' : 'executive', () => (i % 3 ? count('tenders') : tx(async (db) => (await one('select count(*)::int as n from tenders', [], db))!.n)))));
    seen.forEach((n, i) => expect(n).toBe(i % 2 ? 1 : 2));
    await as('pm', () => q('select 1/0')).catch(() => {});
    const c = await pool().connect();
    expect((await c.query(`select current_user = session_user as own, coalesce(current_setting('app.user_id', true), '') as id`)).rows[0]).toEqual({ own: true, id: '' }); c.release();
  });
  it('shows nothing to the database role when nobody is named', async () => {
    const c = await pool().connect();
    try { await c.query('begin; set local role tender_app'); for (const t of PROTECTED) expect((await c.query(`select count(*)::int as n from ${t}`)).rows[0].n, t).toBe(0); }
    finally { await c.query('rollback'); c.release(); }
  });
});

describe('the application with row level security', () => {
  it('does not show a hidden tender because a check for hidden tenders finds nothing', async () => {
    const pm = await user('pm'), runs = async (u: any) => JSON.stringify((await asUser(await asking(u), () => agentsOverview(u))).runs);
    expect(await runs(pm)).not.toMatch(/Water Master Plan|TND-0001/i);
    expect(await runs(await user('executive'))).toMatch(/TND-0001/);
  });
  it('still finds a duplicate of a tender that the person may not see', async () => {
    await http('admin', settings.PUT, { method: 'PUT', json: { key: 'permissions', value: { ...DEFAULTS.permissions, 'tender.create': ['project_manager'] } } });
    expect((await http('pm', tenders.POST, { json: { title: 'Another title', reference: secret.reference, client: secret.client } })).status).toBe(409);
    expect((await http('pm', intake.POST, { form: (() => { const f = new FormData(); f.append('files', new File([new Uint8Array(pick('02'))], 'b.pdf')); return f; })() })).status).toBe(202);
  });
  it('counts all work under System health', async () => {
    const a = await user('admin'), x = (await asUser({ id: a.id, confidential: false }, () => systemPage(a))).checks.find((c) => c.name === 'Row level security');
    expect(x).toMatchObject({ state: 'ok' });
  });
  it('names the person on every page and in every API route', async () => {
    const files = (await readdir('app', { recursive: true })).filter((f) => /(^|\/)(page|layout|route)\.tsx?$/.test(f)), free = ['layout.tsx', 'login/page.tsx', 'api/login/route.ts', 'api/health/route.ts'];
    for (const f of files.filter((f) => !free.includes(f))) {
      const s = await readFile(join('app', f), 'utf8');
      if (f.endsWith('route.ts')) expect(s.match(/export (const|async function|function) (GET|POST|PUT|PATCH|DELETE)\b/g)?.length, f).toBe(s.match(/export const (GET|POST|PUT|PATCH|DELETE) = api\(/g)?.length);
      else expect(s, f).toMatch(/await requireUser\(/);
    }
  });
});
