import { createServer, type Server } from 'node:http';
import { mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act, drain, http, reset, tenderBy } from './helpers';
import * as inboxItem from '@/app/api/inbox/[id]/route';
import * as inbox from '@/app/api/inbox/route';
import * as summaryRoute from '@/app/api/inbox/summary/route';
import * as testRoute from '@/app/api/inbox/test/route';
import { pool, q } from '@/lib/db';
import { checkMail } from '@/lib/mail/watch';
import { eml, tenderText } from '@/lib/samples';

const KEYS = ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET', 'MAIL_ADDRESS'];
const list = async (who = 'coordinator') => (await http(who, inbox.GET)).data;
beforeEach(() => { process.env.MAIL_SIM_DIR = mkdtempSync(join(tmpdir(), 'mail-')); });
beforeEach(reset);
afterEach(() => { for (const k of KEYS) delete process.env[k]; });
afterAll(() => pool().end());

describe('Microsoft 365 mailbox (against a local stand-in for Microsoft Graph)', () => {
  let server: Server, url: string, asked: string[], auth: (string | undefined)[], script: (path: string) => { status?: number; json?: any; body?: Buffer; headers?: Record<string, string> };
  const water = eml('Request for tender: Water plan', tenderText({ title: 'Silver Lakes Water Strategy', ref: 'SLC-1', client: 'Silver Lakes Council', close: '20 March 2031', today: '1 March 2031', location: 'Queensland', type: 'Water', scope: 'Prepare a water strategy.', deliverables: ['Report'], must: ['Tenderers must hold a current builder licence for construction work.'], evaluation: ['Price 100%'], submit: 'Portal.' }));
  const files: Record<string, Buffer> = { a: water, b: eml('Lunch', ['Lunch is at noon.']), c: eml('Tender SLC-2', ['Tender title: Rural Roads Plan', 'Reference number: SLC-2', 'Client: Western Shire', 'Closing date: 20 March 2031 at 2:00 pm AEST']) };
  const head = (id: string, subject: string) => ({ id, subject, internetMessageId: `<${id}@x>`, bodyPreview: 'Preview', receivedDateTime: new Date(Date.now() + 1000).toISOString(), from: { emailAddress: { name: 'Buyer', address: 'buyer@council.example' } } });
  const normal = (path: string) => {
    if (path.includes('/token')) return { json: { access_token: 'T1', expires_in: 3600 } };
    const raw = path.match(/messages\/(\w+)\/\$value/); if (raw) return files[raw[1]] ? { body: files[raw[1]] } : { status: 404, json: {} };
    if (path.includes('step=2')) return { json: { value: [head('b', 'Lunch'), { id: 'gone', '@removed': { reason: 'deleted' } }], '@odata.deltaLink': `${url}/v1.0/delta?step=3` } };
    if (path.includes('step=3')) return { json: { value: [head('a', 'Water plan')], '@odata.deltaLink': `${url}/v1.0/delta?step=3` } };
    return { json: { value: [head('a', 'Water plan')], '@odata.nextLink': `${url}/v1.0/delta?step=2` } };
  };
  beforeAll(async () => {
    server = createServer((req, res) => { const p = decodeURIComponent(req.url!); asked.push(p); auth.push(req.headers.authorization); const r = script(p); res.writeHead(r.status ?? 200, { 'content-type': r.body ? 'text/plain' : 'application/json', ...r.headers }); res.end(r.body ?? JSON.stringify(r.json)); });
    await new Promise<void>((ok) => server.listen(0, ok)); url = `http://localhost:${(server.address() as AddressInfo).port}`;
    process.env.GRAPH_URL = url; process.env.GRAPH_LOGIN_URL = url;
  });
  afterAll(() => { delete process.env.GRAPH_URL; delete process.env.GRAPH_LOGIN_URL; server.close(); });
  let n = 0;
  beforeEach(() => { asked = []; auth = []; script = normal; KEYS.forEach((k) => { process.env[k] = `${k}-${++n}`; }); process.env.MAIL_ADDRESS = 'tenders@company.example'; });

  it('registers and assesses a tender email, and leaves other email alone', async () => {
    expect(await checkMail(true)).toBe(2); await drain();
    const first = asked.find((p) => p.includes('/inbox/messages/delta'))!;
    expect(first).toContain('/users/tenders@company.example/mailFolders/inbox/'); expect(first).toContain('changeType=created'); expect(first).toMatch(/receivedDateTime ge \d{4}/);
    const d = await list(); expect(d.box).toMatchObject({ simulated: false, address: 'tenders@company.example', error: null });
    const m = d.mails.find((x: any) => x.subject === 'Water plan');
    expect(m.tenders).toHaveLength(1); expect(m.tenders[0]).toMatchObject({ title: 'Silver Lakes Water Strategy', recommendation: 'No-Go', stage: 'pursuit', assessing: false });
    expect(d.mails.find((x: any) => x.subject === 'Lunch')).toMatchObject({ category: 'admin', tenders: [] });
    expect(JSON.stringify(d)).not.toContain(process.env.AZURE_CLIENT_SECRET);
    // The advice never decides: the same people still have to.
    expect((await act('coordinator', m.tenders[0].id, { action: 'pursuit', decision: 'pursue' })).status).toBe(403);
    expect(await q('select 1 from decisions')).toHaveLength(0);
  });
  it('continues from the saved position and never reads an email twice', async () => {
    await checkMail(true); asked = [];
    expect(await checkMail()).toBe(0); expect(asked).toHaveLength(0); // not yet time
    expect(await checkMail(true)).toBe(0); expect(asked).toEqual(['/v1.0/delta?step=3']);
    await Promise.all([checkMail(true), checkMail(true)]);
    expect(await q('select 1 from mails')).toHaveLength(2); expect(await q('select 1 from intakes')).toHaveLength(2);
  });
  it('loses nothing when an email cannot be fetched at first', async () => {
    script = (p) => (p.includes('messages/b/') ? { status: 503, json: { error: { code: 'busy' } }, headers: { 'retry-after': '40' } } : normal(p));
    await checkMail(true); const s = (await q('select *, extract(epoch from next_at - now()) as wait from mailboxes'))[0];
    expect(s.last_error).toMatch(/busy/); expect(Number(s.wait)).toBeGreaterThan(30); expect(await q('select 1 from mails')).toHaveLength(1);
    script = normal; expect(await checkMail(true)).toBe(1); expect((await list()).box.error).toBeNull();
    script = (p) => (p.includes('step=3') ? { json: { value: [head('x', 'Broken')], '@odata.deltaLink': `${url}/v1.0/delta?step=3` } } : p.includes('messages/x/') ? { status: 500, json: {} } : normal(p));
    for (let i = 0; i < 7; i++) await checkMail(true);
    expect((await list()).mails.find((x: any) => x.subject === 'Broken').problem).toMatch(/Outlook/);
  });
  it('starts again when Microsoft no longer knows the saved position', async () => {
    await checkMail(true); script = (p) => (p.includes('step=3') ? { status: 410, json: {} } : p.includes('step=2') ? { json: { value: [head('c', 'Tender SLC-2')], '@odata.deltaLink': `${url}/v1.0/delta?step=4` } } : normal(p));
    expect(await checkMail(true)).toBe(1); expect((await list()).box.error).toBeNull(); expect(await q('select 1 from mails')).toHaveLength(3);
  });
  it('explains missing permission and a refused sign-in, without showing secrets', async () => {
    script = (p) => (p.includes('/token') ? normal(p) : { status: 403, json: { error: { code: 'ErrorAccessDenied' } } });
    await checkMail(true); expect((await list()).box.error).toMatch(/Mail\.Read/);
    script = () => ({ status: 401, json: { error: 'invalid_client', error_description: 'AADSTS7000215: Invalid client secret for app 123' } });
    await checkMail(true); expect((await list()).box.error).toMatch(/AADSTS7000215\)/); expect((await list()).box.error).not.toMatch(/app 123/);
  });
  it('never sends the access token to another address', async () => {
    script = (p) => (p.includes('/token') || p.includes('$value') ? normal(p) : { json: { value: [], '@odata.nextLink': 'https://evil.example/steal' } });
    await checkMail(true); expect((await list()).box.error).toMatch(/did not belong/);
  });
  it('does not fall back to the simulation when a setting is missing', async () => {
    delete process.env.AZURE_CLIENT_SECRET; expect(await checkMail(true)).toBe(0);
    expect((await list()).box).toMatchObject({ simulated: false, missing: ['AZURE_CLIENT_SECRET'] });
    expect((await http('coordinator', testRoute.POST, { json: { kind: 'tender' } })).status).toBe(400);
  });
});

describe('simulated mailbox', () => {
  const drop = async (kind: string) => { const r = await http('coordinator', testRoute.POST, { json: { kind } }); await drain(); return r; };
  it('runs a tender, an addendum, a digest and an ordinary email through the workflow', async () => {
    expect((await drop('addendum')).status).toBe(400);
    for (const k of ['tender', 'addendum', 'digest', 'other']) expect((await drop(k)).data.added).toBe(1);
    const { mails, box } = await list(); expect(box.simulated).toBe(true); expect(mails).toHaveLength(4);
    const by = (c: string) => mails.find((m: any) => m.category === c);
    expect(by('new_tender').tenders[0].recommendation).toBeTruthy(); expect(by('addendum').tenders[0]).toMatchObject({ id: by('new_tender').tenders[0].id, outcome: 'updated' });
    expect(by('digest').tenders).toHaveLength(2); expect(by('admin').tenders).toHaveLength(0);
  });
  it('hides the inbox from other roles and confidential tenders from people without access', async () => {
    await drop('tender'); const m = (await list()).mails[0];
    expect((await http('pm', inbox.GET)).status).toBe(403); expect((await http('pm', inboxItem.GET, { id: m.id })).status).toBe(403);
    expect((await http('pm', summaryRoute.GET)).data).toEqual({ unread: 0, latest: null });
    expect((await http('leader', summaryRoute.GET)).data).toMatchObject({ unread: 1, latest: { id: m.id } });
    expect((await http('leader', inboxItem.GET, { id: m.id })).data.text).toMatch(/invited to submit/);
    await http('leader', inboxItem.POST, { id: m.id, method: 'POST' }); expect((await http('leader', summaryRoute.GET)).data.unread).toBe(0);
    await act('coordinator', (await tenderBy('SLC-2027-031')).id, { action: 'confidential', value: true });
    const p = (await import('@/lib/settings')).DEFAULTS.permissions;
    await q(`insert into settings (key, value) values ('permissions', $1)`, [JSON.stringify({ ...p, 'tender.confidential': ['tender_coordinator'] })]);
    expect((await list('leader')).mails).toHaveLength(0); expect((await http('leader', inboxItem.GET, { id: m.id })).status).toBe(404);
  });
});
