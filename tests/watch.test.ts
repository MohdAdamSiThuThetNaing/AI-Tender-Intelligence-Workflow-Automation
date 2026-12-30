import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act, http, reset, tenderBy, upload } from './helpers';
import * as browserError from '@/app/api/system/error/route';
import * as summary from '@/app/api/system/summary/route';
import * as system from '@/app/api/system/route';
import * as tenders from '@/app/api/tenders/route';
import { api } from '@/lib/api';
import { asking, login } from '@/lib/auth';
import { lastBackup, startBackup } from '@/lib/backup';
import { asUser, one, pool, q } from '@/lib/db';
import { clean, logError } from '@/lib/errorlog';
import { watchSystem } from '@/lib/monitor';
import { buildSamples } from '@/lib/samples';

let S: Record<string, Buffer>, dir: string;
const pick = (n: string) => S[Object.keys(S).find((x) => x.startsWith(n))!];
const view = async (v: string, who = 'admin') => http(who, system.GET, { query: `/system?view=${v}` });
const post = (json: object, who = 'admin') => http(who, system.POST, { json });
const alerts = (value: object) => q(`insert into settings (key, value) values ('alerts', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify({ enabled: true, dailyBackup: false, ...value })]);
beforeAll(async () => { S = await buildSamples(); dir = await mkdtemp(join(tmpdir(), 'tb-')); process.env.BACKUP_DIR = dir; });
beforeEach(reset);
afterAll(async () => { delete process.env.BACKUP_DIR; delete process.env.TEAMS_WEBHOOK_URL; await rm(dir, { recursive: true, force: true }); await pool().end(); });

describe('what only an administrator may see', () => {
  it('is closed for every other role, also in the database', async () => {
    for (const who of ['coordinator', 'executive', 'reviewer']) { for (const v of ['status', 'held', 'errors', 'signin', 'quality', 'history']) expect((await view(v, who)).status, `${who} ${v}`).toBe(403); expect((await http(who, summary.GET)).status).toBe(403); expect((await post({ action: 'backup' }, who)).status).toBe(403); }
    await logError('api', 'GET /x', new Error('secret detail'));
    const u = (await one<any>(`select id, email, name, role, portfolio from users where role = 'administrator'`))!;
    for (const t of ['app_errors', 'problems', 'sign_ins', 'backups']) expect(await asUser(await asking(u), () => q(`select 1 from ${t}`)), t).toHaveLength(0);
    expect((await view('nothing')).status).toBe(400);
  });
});

describe('errors', () => {
  it('are counted, cleaned, shown with their number and can be marked as fixed', async () => {
    const broken = api(null, async () => { throw new Error('Could not reach postgresql://bob:pa55@db.example/x for 0b0c8f7e-1111-4222-8333-444455556666'); });
    const a = await http('pm', broken as any), b = await http('pm', broken as any);
    expect(a.status).toBe(500); await expect.poll(async () => (await one('select count from app_errors'))?.count).toBe(2);
    const [e] = (await view('errors')).data; expect(e).toMatchObject({ source: 'api', count: 2, message: 'Could not reach [address] for :id' }); expect(e.person).toBeTruthy();
    expect([a, b].some((r) => r.data.error.message.includes(e.ref))).toBe(true);
    expect((await view('status')).data.checks.find((c: any) => c.name === 'Errors').state).toBe('warn');
    expect((await post({ action: 'fixed', id: e.id })).status).toBe(200); expect((await post({ action: 'fixed', id: e.id })).status).toBe(409);
    expect((await view('errors')).data).toHaveLength(0);
    await http('pm', broken as any); await expect.poll(async () => (await view('errors')).data.length).toBe(1); // it came back
  });
  it('of a wrong request are not written down', async () => { expect((await http('pm', tenders.POST, { json: {} })).status).toBeGreaterThanOrEqual(400); expect(await q('select 1 from app_errors')).toHaveLength(0); });
  it('hide keys', () => { expect(clean('x Bearer abc.def key AIzaSyA1234567890abc https://h.example/p?token=zzz&a=1')).toBe('x Bearer [hidden] key [key] https://h.example/p?token=[hidden]&a=1'); });
  it('of one browser are limited', async () => { for (let i = 0; i < 25; i++) await http('reviewer', browserError.POST, { json: { message: `Broken ${i}`, path: '/register' } }); expect(await q('select 1 from app_errors')).toHaveLength(20); });
});

describe('held-up tenders', () => {
  it('name the reason and the person, and hide a confidential title', async () => {
    await upload({ 'a.pdf': pick('01'), 'bad.pdf': pick('08') }); const t = await tenderBy('RSC-2027-014');
    let d = (await view('held')).data; expect(d.map((x: any) => x.why)).toEqual(expect.arrayContaining([expect.stringMatching(/file/)])); expect(d.some((x: any) => x.tenderId === t.id)).toBe(false);
    await q(`update tenders set stage_since = now() - interval '3 days' where id = $1`, [t.id]);
    d = (await view('held')).data; expect(d.find((x: any) => x.tenderId === t.id)).toMatchObject({ why: 'Waiting for the decision to pursue or decline', who: expect.stringMatching(/\w/) });
    await q(`update tenders set closing_at = now() - interval '1 day', confidential = true where id = $1`, [t.id]);
    await q(`insert into settings (key, value) select 'permissions', $1::jsonb`, [JSON.stringify({ ...(await import('@/lib/settings')).DEFAULTS.permissions, 'tender.confidential': ['executive'] })]);
    d = (await view('held')).data; expect(d[0]).toMatchObject({ bad: true, tenderId: null, what: expect.stringMatching(/^TND-\d+ Confidential tender$/) }); expect(JSON.stringify(d)).not.toMatch(/Riverbend|a\.pdf/);
  });
  it('are empty when nothing waits', async () => { expect((await view('held')).data).toEqual([]); });
});

describe('the AI quality of each week', () => {
  it('counts eight weeks, and corrections in the present one', async () => {
    await upload({ 'a.pdf': pick('01') }); const t = await tenderBy('RSC-2027-014'); await act('coordinator', t.id, { action: 'edit', fields: { client: 'Another client' } });
    const d = (await view('quality')).data; expect(d).toHaveLength(8); expect(d[0]).toMatchObject({ tenders: 1, corrected: 1, wrong: 0, failed: 0 }); expect(d[0].runs).toBeGreaterThan(0); expect(d[1].tenders).toBe(0);
  });
});

describe('problems over time', () => {
  it('have a start and an end, and the channel hears about both once', async () => {
    const got: string[] = []; let status = 500;
    const srv = createServer((r, s) => { let b = ''; r.on('data', (x) => { b += x; }).on('end', () => { got.push(b); s.statusCode = status; s.end(); }); }); await new Promise<void>((ok) => srv.listen(0, ok));
    process.env.TEAMS_WEBHOOK_URL = `http://localhost:${(srv.address() as any).port}/hook`;
    try {
      await q(`insert into jobs (type, payload, dedupe_key) values ('sync', '{"id":"x"}', 'x')`); await q(`insert into app_errors (source, place, message, count) values ('api','GET /x','Broken',50)`);
      await watchSystem(); await watchSystem();
      const open = await q(`select name, state from problems where ended_at is null order by name`); expect(open).toEqual(expect.arrayContaining([{ name: 'Errors', state: 'bad' }, { name: 'Backup', state: 'warn' }])); expect(new Set(open.map((o) => o.name)).size).toBe(open.length);
      expect(got).toHaveLength(0); // not yet a minute
      expect((await http('admin', summary.GET)).data.problems).toBe(open.length);
      await q(`update problems set started_at = now() - interval '2 minutes'`);
      await watchSystem(); expect(got).toHaveLength(1); expect(await q('select 1 from problems where told_at is not null')).toHaveLength(0); // refused, so it tries again
      status = 200; await q(`delete from app_errors where place = 'alerts'`); await watchSystem(); await watchSystem(); expect(got).toHaveLength(2); expect(got[1]).toMatch(/Tender Buddy has a problem/); expect(got[1]).toMatch(/Errors/); expect(got[1]).not.toMatch(/Backup/);
      await q('update app_errors set fixed_at = now()'); await watchSystem(); await watchSystem(); expect(got).toHaveLength(3); expect(got[2]).toMatch(/Working again/);
      expect((await view('history')).data.find((p: any) => p.name === 'Errors').ended_at).toBeTruthy();
      await alerts({ enabled: false }); await q(`insert into app_errors (source, place, message, count) values ('api','GET /y','Broken',50)`); await watchSystem(); await q(`update problems set started_at = now() - interval '2 minutes'`); await watchSystem(); expect(got).toHaveLength(3);
    } finally { delete process.env.TEAMS_WEBHOOK_URL; srv.close(); }
  });
});

describe('backup', () => {
  it('writes a private file that can be read back, and keeps the newest 14', async () => {
    for (let i = 10; i < 26; i++) await writeFile(join(dir, `tender-buddy-2020-01-${i}-10-00-00.dump`), 'x'); await writeFile(join(dir, 'my own file.dump'), 'x');
    const { done } = await startBackup(null); await expect(startBackup(null)).rejects.toThrow(/already running/); await done;
    const b = await lastBackup(); expect(b.good).toMatchObject({ status: 'done' }); expect(Number(b.good!.size)).toBeGreaterThan(1000);
    expect((await stat(b.good!.file)).mode & 0o077).toBe(0);
    const files = await readdir(dir); expect(files.filter((f) => f.startsWith('tender-buddy-'))).toHaveLength(14); expect(files).toContain('my own file.dump'); expect(files.some((f) => f.endsWith('.part'))).toBe(false);
    expect((await view('status')).data.checks.find((c: any) => c.name === 'Backup').state).toBe('ok');
  });
  it('explains a failure without the password', async () => {
    const url = process.env.DATABASE_URL!; const u = new URL(url); u.pathname = '/does_not_exist_x';
    process.env.DATABASE_URL = u.href; try { await (await startBackup(null)).done; } finally { process.env.DATABASE_URL = url; }
    const b = await lastBackup(); expect(b.latest!.status).toBe('failed'); expect(b.latest!.error).toMatch(/does_not_exist_x/); if (u.password) expect(b.latest!.error).not.toContain(`:${u.password}@`);
    expect((await view('status')).data.checks.find((c: any) => c.name === 'Backup').state).toBe('bad');
  });
  it('runs every day only when it is turned on', async () => {
    await watchSystem(); expect(await q('select 1 from backups')).toHaveLength(0);
    await alerts({ enabled: false, dailyBackup: true }); await watchSystem(); await expect.poll(async () => (await lastBackup()).good !== null, { timeout: 15_000 }).toBe(true); await watchSystem(); expect(await q('select 1 from backups')).toHaveLength(1);
  });
});

// Last, because the account stays locked for five minutes.
describe('sign-ins', () => {
  it('are counted for real accounts, and an unknown address is never kept', async () => {
    for (let i = 0; i < 9; i++) await login('pm@example.test', 'wrong').catch(() => {});
    await login('my-secret-password', 'x').catch(() => {});
    const d = (await view('signin')).data; expect(d.people[0]).toMatchObject({ email: 'pm@example.test', wrong: 9 }); expect(d.unknown).toBe(1);
    expect((await q(`select result, count(*)::int as n from sign_ins where user_id is not null group by result order by result`)).filter((r) => r.result !== 'ok')).toEqual([{ result: 'blocked', n: 1 }, { result: 'wrong', n: 8 }]);
    expect(JSON.stringify(await q('select * from sign_ins'))).not.toMatch(/secret/);
    expect((await view('status')).data.checks.find((c: any) => c.name === 'Sign-in').state).toBe('warn');
  });
});
