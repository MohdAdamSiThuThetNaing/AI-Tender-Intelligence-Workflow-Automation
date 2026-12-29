import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, drain, get, http, reset, tenderBy, upload } from './helpers';
import * as assistant from '@/app/api/assistant/route';
import * as auditRoute from '@/app/api/audit/route';
import * as password from '@/app/api/password/route';
import * as system from '@/app/api/system/route';
import * as settings from '@/app/api/settings/route';
import * as tenders from '@/app/api/tenders/route';
import * as users from '@/app/api/users/route';
import { auditPage, detailText } from '@/lib/auditlog';
import { COOKIE, login, type User } from '@/lib/auth';
import { one, pool, q } from '@/lib/db';
import { approvals, monthPlan } from '@/lib/plan';
import { eml, tenderText } from '@/lib/samples';
import { getSettings } from '@/lib/settings';

const file = (ref: string, title: string, close = '20 March 2031') => eml('Tender', tenderText({ title, ref, client: `${title} Council`, close, today: '1 March 2031', location: 'Queensland', type: 'Water', scope: 'Water master planning.', deliverables: ['Report'], must: ['Tenderers must hold ISO 9001 quality management certification.'], evaluation: ['Price 100%'], submit: 'Portal.' }));
const person = async (who: string) => (await one<User>('select id, email, name, role, portfolio from users where email = $1', [`${who}@example.test`]))!;
const manage = (json: object, who = 'admin') => http(who, users.POST, { json });
const as = (token: string, handler: any, json: object) => http(null, handler, { json, headers: { cookie: `${COOKIE}=${token}` } });
beforeEach(reset);
afterEach(() => { delete process.env.GEMINI_API_KEY; });
afterAll(() => pool().end());

describe('users', () => {
  it('get a first password that they must change before anything else', async () => {
    const r = await manage({ action: 'add', email: 'New.Person@Example.test', name: 'Nia New', role: 'reviewer', portfolio: 'Water' }); expect(r.status).toBe(200);
    expect((await manage({ action: 'add', email: 'new.person@example.test', name: 'Twice', role: 'reviewer', portfolio: null })).status).toBe(409);
    expect(await one(`select portfolio from users where email = 'new.person@example.test'`)).toEqual({ portfolio: null }); // only a Portfolio Leader has one
    const a = (await login('new.person@example.test', r.data.password)).token, b = (await login('new.person@example.test', r.data.password)).token;
    expect((await http(null, tenders.GET, { headers: { cookie: `${COOKIE}=${a}` } })).data.error.code).toBe('password');
    for (const [json, m] of [[{ current: 'wrong', next: 'a-long-enough-one' }, /not correct/], [{ current: r.data.password, next: 'short' }, /at least 10/], [{ current: r.data.password, next: r.data.password }, /differs/], [{ current: r.data.password, next: 'new.person-2027' }, /email name/]] as [object, RegExp][]) { const x = await as(a, password.POST, json); expect(x.status).toBe(400); expect(x.data.error.message).toMatch(m); }
    expect((await as(a, password.POST, { current: r.data.password, next: 'a-long-enough-one' })).status).toBe(200);
    expect((await http(null, tenders.GET, { headers: { cookie: `${COOKIE}=${a}` } })).status).toBe(200); expect((await http(null, tenders.GET, { headers: { cookie: `${COOKIE}=${b}` } })).status).toBe(401); // the other device is signed out
    expect(JSON.stringify(await q('select * from audit_log'))).not.toContain(r.data.password);
  });
  it('lose access at once when they are switched off, and keep their history', async () => {
    await upload({ 'a.eml': file('US-1', 'Lake Study') }); const t = await tenderBy('US-1'), pm = await person('pm'); await act('coordinator', t.id, { action: 'assign', userId: pm.id });
    expect((await manage({ action: 'switch', id: pm.id, active: false })).status).toBe(200); expect((await http('pm', tenders.GET)).status).toBe(401); await expect(login('pm@example.test', 'test-password-1')).rejects.toThrow(/switched off/);
    const d = await get(t.id); expect(d.users.find((u: any) => u.id === pm.id)).toBeTruthy(); // still shown where the person is responsible
    await upload({ 'b.eml': file('US-2', 'Hill Survey') }); const o = await tenderBy('US-2'); expect((await get(o.id)).users.find((u: any) => u.id === pm.id)).toBeUndefined(); expect((await act('coordinator', o.id, { action: 'assign', userId: pm.id })).status).toBe(400);
    await manage({ action: 'switch', id: pm.id, active: true }); expect((await login('pm@example.test', 'test-password-1')).token).toBeTruthy();
  });
  it('can be managed only by an administrator, who cannot lock everybody out', async () => {
    const me = await person('admin'), pm = await person('pm');
    expect((await http('coordinator', users.GET)).status).toBe(403); expect((await manage({ action: 'switch', id: pm.id, active: false }, 'executive')).status).toBe(403);
    expect((await manage({ action: 'switch', id: me.id, active: false })).status).toBe(400); expect((await manage({ action: 'edit', id: me.id, name: 'Ada', role: 'reviewer', portfolio: null })).status).toBe(400); expect((await manage({ action: 'edit', id: me.id, name: 'Ada New', role: 'administrator', portfolio: null })).status).toBe(200);
    expect((await manage({ action: 'edit', id: pm.id, name: 'Pat', role: 'portfolio_leader', portfolio: 'Space' })).status).toBe(400); expect((await manage({ action: 'edit', id: pm.id, name: 'Pat', role: 'portfolio_leader', portfolio: 'Water' })).status).toBe(200);
    const r = await manage({ action: 'reset', id: pm.id }); await expect(login('pm@example.test', 'test-password-1')).rejects.toThrow(/incorrect/); expect((await login('pm@example.test', r.data.password)).token).toBeTruthy();
    expect(JSON.stringify((await http('admin', users.GET)).data)).not.toMatch(/hash/);
  });
});

describe('approvals and calendar', () => {
  it('show each person what waits for them', async () => {
    await upload({ 'a.eml': file('AP-1', 'Lake Study') }); const t = await tenderBy('AP-1'), leader = await person('leader'), boss = await person('executive');
    let a = await approvals(leader); expect(a.mine.map((x) => x.id)).toEqual([t.id]); expect(a.mine[0]).toMatchObject({ kind: 'pursuit', must: { all: 1, met: 1 }, who: ['Lena Leader'] }); expect((await approvals(boss)).others).toHaveLength(1);
    await act('leader', t.id, { action: 'pursuit', decision: 'pursue' }); a = await approvals(leader); expect([a.mine.length, a.others.length, a.done.length]).toEqual([0, 0, 1]);
    await act('coordinator', t.id, { action: 'confidential', value: true }); const pm = await approvals(await person('pm')); expect(pm.done).toHaveLength(0);
  });
  it('puts dates on the right day and warns about dates that clash', async () => {
    await upload({ 'a.eml': file('CA-1', 'Lake Study', '20 March 2031'), 'b.eml': file('CA-2', 'Hill Survey', '22 March 2031'), 'c.eml': file('CA-3', 'Bridge Report', '30 March 2031') });
    const pm = await person('pm'), ada = await person('admin'), c = await person('coordinator'); for (const r of ['CA-1', 'CA-2', 'CA-3']) await act('coordinator', (await tenderBy(r)).id, { action: 'assign', userId: pm.id });
    let p = await monthPlan(c, '2031-03'); expect(p.entries.map((e) => [e.day, e.time])).toEqual([['2031-03-20', '14:00'], ['2031-03-22', '14:00'], ['2031-03-30', '14:00']]);
    expect(p.warnings).toHaveLength(1); expect(p.warnings[0].text).toMatch(/Pat Manager has 2 tenders/); expect(p.warnings[0].tenders).toHaveLength(2); expect((await monthPlan(c, '2031-04')).entries).toEqual([]);
    await q(`insert into absences (user_id, stand_in_id, from_date, to_date, created_by) values ($1,$2,'2031-03-29','2031-04-02',$2)`, [pm.id, ada.id]); p = await monthPlan(c, '2031-03'); expect(p.warnings.some((w) => /is away when/.test(w.text) && w.tenders[0].title === 'Bridge Report')).toBe(true);
    // A late evening in Brisbane is still that day, although it is another day in UTC.
    await q(`update tenders set closing_at = '2031-03-20T20:00Z' where reference = 'CA-3'`); expect((await monthPlan(c, '2031-03')).entries.find((e) => e.title === 'Bridge Report')!.day).toBe('2031-03-21');
  });
});

describe('the audit log', () => {
  it('can be filtered and exported, without tenders that the person may not see', async () => {
    await upload({ 'a.eml': file('AU-1', 'Secret Lake') }); const t = await tenderBy('AU-1'), ada = await person('admin'); await act('coordinator', t.id, { action: 'confidential', value: true });
    expect((await auditPage(ada, { tender: 'Secret' }, 1)).total).toBeGreaterThan(1); expect((await auditPage(ada, { person: 'Cora Coordinator', action: 'Marked confidential' }, 1)).rows).toHaveLength(1); expect((await auditPage(ada, { from: '2099-01-01' }, 1)).total).toBe(0); expect((await auditPage(ada, { from: 'nonsense', tender: "'; drop table users;--" }, 99)).total).toBe(0);
    const x = await http('admin', auditRoute.GET, { query: '?tender=Secret' }); expect(x.status).toBe(200); const Excel = (await import('exceljs')).default, wb = new Excel.Workbook(); await wb.xlsx.load(x.data); expect(wb.worksheets[0].rowCount).toBeGreaterThan(2);
    expect((await one(`select detail from audit_log where action = 'Audit log exported'`))!.detail).toMatchObject({ tender: 'Secret' }); expect((await http('executive', auditRoute.GET)).status).toBe(403);
    const p = (await getSettings()).permissions; await http('admin', settings.PUT, { method: 'PUT', json: { key: 'permissions', value: { ...p, 'tender.confidential': ['executive'] } } });
    expect((await auditPage(ada, { tender: 'Secret' }, 1)).total).toBe(0); expect(JSON.stringify((await auditPage(ada, {}, 1)).rows.filter((r) => r.tender_id))).toBe('[]');
    expect(detailText({ a: 1, b: null, c: [], d: { x: 2 } })).toBe('a: 1\nd: {"x":2}');
  });
});

describe('system health and the AI budget', () => {
  it('lists failed work and starts it again', async () => {
    await upload({ 'a.eml': file('SY-1', 'Lake Study') }); const t = await tenderBy('SY-1'); await q(`update jobs set status = 'failed', last_error = 'Gemini error 402' where type = 'assess'`);
    let d = (await http('admin', system.GET)).data; expect(d.failed).toMatchObject([{ work: 'Assessment', tenderId: t.id, error: 'AI service error 402' }]); expect(d.checks.find((c: any) => c.name === 'Database version').state).toBe('ok'); expect((await http('pm', system.GET)).status).toBe(403);
    await q('update tenders set confidential = true'); const p = (await getSettings()).permissions; await q(`insert into settings (key, value) values ('permissions', $1)`, [JSON.stringify({ ...p, 'tender.confidential': ['executive'] })]); expect((await http('admin', system.GET)).data.failed[0]).toMatchObject({ about: 'A confidential tender', tenderId: null });
    expect((await http('admin', system.POST, { json: { action: 'retry', id: d.failed[0].id } })).data.count).toBe(1); await drain(); d = (await http('admin', system.GET)).data; expect(d.failed).toEqual([]); expect((await http('admin', system.POST, { json: { action: 'retry' } })).status).toBe(409);
  });
  it('stops all agents at the limit, loses nothing, and goes on when the limit is raised', async () => {
    const set = (monthlyLimit: number) => http('admin', settings.PUT, { method: 'PUT', json: { key: 'budget', value: { monthlyLimit, inputPrice: 2, outputPrice: 10 } } });
    await q(`insert into agent_runs (agent, label, status, tokens_in, tokens_out) values ('watcher','x','done',500000,100000)`); await q(`insert into agent_runs (agent, label, status, tokens_in, started_at) values ('watcher','old','done',90000000, now() - interval '40 days')`);
    await set(2); process.env.GEMINI_API_KEY = 'test';
    expect((await http('admin', system.GET)).data.spent).toMatchObject({ cost: 2, limit: 2, over: true });
    const r = await http('pm', assistant.POST, { json: { question: 'What closes soon?' } }); expect(r.status).toBe(409); expect(r.data.error.message).toMatch(/budget for this month is used up/);
    await upload({ 'a.eml': file('BU-1', 'Lake Study') }); expect(await tenderBy('BU-1')).toBeUndefined(); expect((await q(`select 1 from jobs where status = 'queued'`)).length).toBe(1);
    await set(50); delete process.env.GEMINI_API_KEY; await drain(); expect(await tenderBy('BU-1')).toBeTruthy();
    expect((await set(-1)).status).toBe(400); await set(2); expect((await http('pm', assistant.POST, { json: { question: 'What closes soon?' } })).status).toBe(200); // the rules cost nothing
  });
});
