import { createServer } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { act, drain, get, http, reset, tenderBy, upload } from './helpers';
import * as assistant from '@/app/api/assistant/route';
import * as documents from '@/app/api/documents/[id]/route';
import * as intakeItem from '@/app/api/intake/[id]/route';
import * as exportRoute from '@/app/api/register/export/route';
import * as importRoute from '@/app/api/register/import/route';
import * as settings from '@/app/api/settings/route';
import * as tenders from '@/app/api/tenders/route';
import { score } from '@/lib/assess';
import { pool, q } from '@/lib/db';
import { runJobs } from '@/lib/jobs';
import { overview } from '@/lib/overview';
import { locate, parseFile } from '@/lib/parse';
import { buildSamples } from '@/lib/samples';
import { DEFAULTS } from '@/lib/settings';
import { simulated } from '@/lib/sharepoint/simulated';
import { writtenTz, zonedToUtc } from '@/lib/text';

let S: Record<string, Buffer>;
const pick = (n: string) => S[Object.keys(S).find((x) => x.startsWith(n))!];
const doc = (...l: string[]) => Buffer.from(l.join('\n'));
beforeAll(async () => { S = await buildSamples(); });
beforeEach(reset);
afterAll(() => pool().end());

describe('timezones written in a document', () => {
  it('reads the names and offsets of all Australian zones, and never reads "UTC+10:30" as UTC', () => {
    const at = (quote: string, local: string) => { const z = writtenTz(quote); return z ? zonedToUtc(local, z).toISOString() : null; };
    expect(at('8 February 2027, 3:00 pm ACDT (UTC+10:30)', '2027-02-08T15:00')).toBe('2027-02-08T04:30:00.000Z');
    expect(at('25 January 2027, 2:00 pm AWST (UTC+08:00)', '2027-01-25T14:00')).toBe('2027-01-25T06:00:00.000Z');
    expect(at('2 February 2027, 12:00 pm AEDT (UTC+11:00)', '2027-02-02T12:00')).toBe('2027-02-02T01:00:00.000Z');
    expect(at('5 May 2027, 3:00 pm (UTC+8)', '2027-05-05T15:00')).toBe('2027-05-05T07:00:00.000Z');
    expect(at('5 May 2027, 3:00 pm UTC', '2027-05-05T15:00')).toBe('2027-05-05T15:00:00.000Z');
    expect(at('5 May 2027, 3:00 pm', '2027-05-05T15:00')).toBeNull();
  });
});

describe('files that cannot be read', () => {
  it('reports damaged, empty and locked files, and creates nothing', async () => {
    const r = await upload({ 'a.pdf': pick('08'), 'b.docx': Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2]), 'c.zip': Buffer.from('nope'), 'd.txt': Buffer.alloc(0) });
    expect(r.map((x) => x.status)).toEqual(Array(4).fill('needs_review'));
    expect(r[0].error).toMatch(/damaged/); expect(r[1].error).toMatch(/password/); expect(r[2].error).toMatch(/ZIP is damaged/);
    expect((await q('select 1 from tenders'))).toHaveLength(0);
  });
  it('keeps the good files of a ZIP and names the bad one', async () => {
    const z = new JSZip(); z.file('tender.pdf', pick('01')); z.file('locked.xlsx', Buffer.from([0xd0, 0xcf, 0x11, 0xe0]));
    const [i] = await upload({ 'mix.zip': await z.generateAsync({ type: 'nodebuffer' }) });
    expect(i).toMatchObject({ status: 'done', error: expect.stringContaining('locked.xlsx') });
    expect((await get((await tenderBy('RSC-2027-014')).id)).documents).toHaveLength(2);
  });
  it('reads an email that has only HTML', async () => {
    const [i] = await upload({ 'h.eml': Buffer.from('From: a@example.test\r\nSubject: Tender\r\nMIME-Version: 1.0\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<html><body><p>Title: Park Design</p><p>Reference: PK-1</p><p>Client: Town B</p></body></html>') });
    expect(i.status).toBe('done');
    expect(await tenderBy('PK-1')).toMatchObject({ title: 'Park Design', client: 'Town B' });
  });
  it('sends a scanned PDF to OCR instead of guessing', async () => {
    const { PDFDocument } = await import('pdf-lib'); const p = await PDFDocument.create(); p.addPage();
    expect((await parseFile({ filename: 's.pdf', content: Buffer.from(await p.save()) })).status).toBe('needs_ocr');
  });
  it('refuses unknown types and people without the right', async () => {
    const f = new FormData(); f.append('files', new File(['x'], 'x.exe'));
    const intake = await import('@/app/api/intake/route');
    expect((await http('coordinator', intake.POST, { form: f })).status).toBe(400);
    const g = new FormData(); g.append('files', new File(['x'], 'x.txt'));
    expect((await http('executive', intake.POST, { form: g })).status).toBe(403);
  });
});

describe('conflicting and uncertain information', () => {
  it('asks a person when a normal document disagrees, and keeps the current value', async () => {
    await upload({ 'a.txt': doc('Title: Bridge Study', 'Reference: BR-1', 'Client: Town A', 'Closing date: 1 March 2031 at 2:00 pm AEST') });
    await upload({ 'b.txt': doc('Title: Bridge Study', 'Reference: BR-1', 'Client: Town A', 'Closing date: 5 March 2031 at 2:00 pm AEST') });
    const t = await tenderBy('BR-1'); let d = await get(t.id);
    expect(d.tender.closing_at).toMatch(/^2031-03-01T04/);
    const c = d.changes.find((x: any) => x.status === 'conflict');
    await act('coordinator', t.id, { action: 'resolve_change', changeId: c.id, accept: true });
    d = await get(t.id);
    expect(d.tender).toMatchObject({ closing_at: expect.stringMatching(/^2031-03-05T04/), closing_has_time: true });
  });
  it('holds an addendum for an unknown tender, then applies it to the tender a person chooses', async () => {
    const [i] = await upload({ 'x.eml': pick('04') });
    expect(i.status).toBe('needs_review');
    expect(await q('select 1 from tenders')).toHaveLength(0);
    const { data } = await http('coordinator', tenders.POST, { json: { title: 'Riverbend plan (early notice)' } });
    expect((await http('coordinator', intakeItem.POST, { id: i.id, json: { action: 'link', tenderId: data.id } })).status).toBe(200);
    await drain();
    expect((await get(data.id)).tender.closing_at).toBeTruthy();
    expect((await http('coordinator', intakeItem.POST, { id: i.id, json: { action: 'dismiss' } })).status).toBe(409);
  });
  it('asks before treating similar tenders as one, and can register the second one', async () => {
    await upload({ 'a.txt': doc('Title: Creek Flood Study Stage 1', 'Client: Town A') });
    const [i] = await upload({ 'b.txt': doc('Title: Creek Flood Study Stage 2', 'Client: Town A', 'Location: North') });
    if (i.status === 'needs_review') { await http('coordinator', intakeItem.POST, { id: i.id, json: { action: 'create' } }); await drain(); }
    expect(await q('select 1 from tenders')).toHaveLength(2);
  });
  it('two different reference numbers are two tenders, even with the same title', async () => {
    await upload({ 'a.txt': doc('Title: Annual Panel', 'Reference: P-2030', 'Client: Town A') });
    await upload({ 'b.txt': doc('Title: Annual Panel', 'Reference: P-2031', 'Client: Town A') });
    expect(await q('select 1 from tenders')).toHaveLength(2);
  });
});

describe('approvals and concurrent work', () => {
  const ready = async () => { await upload({ 'a.pdf': pick('05') }); const t = await tenderBy('HPA-88120'); await act('leader', t.id, { action: 'pursuit', decision: 'pursue' }); await act('coordinator', t.id, { action: 'create_folder' }); const u = (await get(t.id)).users[0]; await act('coordinator', t.id, { action: 'assign', userId: u.id }); await act('coordinator', t.id, { action: 'request_formal' }); return t.id as string; };
  it('nobody can record Go while a mandatory requirement is not met', async () => {
    const id = await ready();
    const r = await act('executive', id, { action: 'formal', decision: 'go', comments: 'I want it' });
    expect(r.status).toBe(409); expect(r.data.error.message).toMatch(/builder licence/);
    expect((await get(id)).decisions.filter((d: any) => d.kind === 'formal')).toHaveLength(0);
  });
  it('refuses a change made on an old version, and repeated or skipped steps', async () => {
    const id = await ready(), { version } = (await get(id)).tender;
    const both = await Promise.all([act('executive', id, { action: 'formal', decision: 'hold', comments: 'A', version }, false), act('executive', id, { action: 'formal', decision: 'no_go', comments: 'B', version }, false)]);
    expect(both.map((x) => x.status).sort()).toEqual([200, 409]);
    expect((await act('leader', id, { action: 'pursuit', decision: 'pursue' })).status).toBe(409);
    expect((await act('coordinator', id, { action: 'outcome', outcome: 'won' })).status).toBe(409);
  });
  it('a Portfolio Leader decides only for the own portfolio', async () => {
    const { data } = await http('coordinator', tenders.POST, { json: { title: 'Road plan', portfolio: 'Strategy' } }); await drain();
    expect((await act('leader', data.id, { action: 'pursuit', decision: 'pursue' })).status).toBe(403);
  });
  it('permissions can be changed in Settings', async () => {
    const id = await ready();
    const value = { ...DEFAULTS.permissions, 'formal.decide': ['reviewer'] };
    expect((await http('coordinator', settings.PUT, { method: 'PUT', json: { key: 'permissions', value } })).status).toBe(403);
    expect((await http('admin', settings.PUT, { method: 'PUT', json: { key: 'permissions', value } })).status).toBe(200);
    expect((await act('executive', id, { action: 'formal', decision: 'hold', comments: 'x' })).status).toBe(403);
    expect((await act('reviewer', id, { action: 'formal', decision: 'hold', comments: 'x' })).status).toBe(200);
  });
  it('the audit log cannot be changed or deleted', async () => {
    await ready();
    await expect(q(`update audit_log set action = 'x'`)).rejects.toThrow(/append-only/);
    await expect(q('delete from audit_log')).rejects.toThrow(/append-only/);
  });
});

describe('confidential tenders', () => {
  it('are hidden everywhere from people without access', async () => {
    await upload({ 'a.pdf': pick('01') });
    const t = await tenderBy('RSC-2027-014'); const d = await get(t.id);
    expect((await act('leader', t.id, { action: 'pursuit', decision: 'pursue' })).status).toBe(200);
    await act('coordinator', t.id, { action: 'confidential', value: true });
    const board = async (role: string) => { const o = await overview((await q('select * from users where role = $1', [role]))[0] as any); return [o.open.length, o.decisions.length]; };
    expect(await board('project_manager')).toEqual([0, 0]); expect(await board('executive')).toEqual([1, 1]);
    expect((await http('pm', tenders.GET)).data.tenders).toHaveLength(0);
    expect((await get(t.id, 'pm')).error.code).toBe('not_found');
    expect((await http('pm', documents.GET, { id: d.documents[0].id })).status).toBe(404);
    const a = (await http('pm', assistant.POST, { json: { question: 'What is the water master plan demand forecast for RSC-2027-014?' } })).data;
    expect(a.sources).toHaveLength(0); expect(JSON.stringify(a)).not.toMatch(/Riverbend/);
    expect((await http('pm', assistant.POST, { json: { question: 'risks?', tenderId: t.id } })).data.sources).toHaveLength(0);
    expect((await http('executive', documents.GET, { id: d.documents[0].id })).status).toBe(200);
    await act('coordinator', t.id, { action: 'assign', userId: d.users.find((u: any) => u.role === 'project_manager').id });
    expect((await http('pm', tenders.GET)).data.tenders).toHaveLength(1);
  });
  it('blocks requests from other sites', async () => {
    expect((await http('coordinator', tenders.POST, { json: { title: 'Forged' }, headers: { origin: 'https://evil.example', host: 'localhost:3100' } })).status).toBe(403);
  });
});

describe('an alert email about a registered tender', () => {
  const listed = (ref: string, title: string, date: string) => [`Title: ${title}`, `Reference: ${ref}`, 'Client: Alert Town Council', `Publication date: ${date}`, 'Closing: 20 March 2027, 2:00 pm AEST', ''];
  const alert = () => Buffer.from(['From: alerts@example.test', 'Subject: Weekly tender digest', 'Content-Type: text/plain; charset=utf-8', '', 'This week there are two opportunities.', '', ...listed('AL-101', 'Alert Creek Flood Study', '10 January 2027'), ...listed('AL-102', 'Alert Road Safety Review', '10 January 2027')].join('\r\n'));
  it('does not question the publication date of the tender document, in either order', async () => {
    const original = doc('Request for Tender', ...listed('AL-101', 'Alert Creek Flood Study', '6 January 2027'));
    for (const order of [['a.txt', 'b.eml'], ['b.eml', 'a.txt']]) {
      await reset();
      for (const n of order) await upload({ [n]: n === 'a.txt' ? original : alert() });
      expect(await q('select 1 from tenders')).toHaveLength(2);
      expect((await tenderBy('AL-101')).publication_date).toBe('2027-01-06');
      expect(await q(`select 1 from changes where status = 'conflict'`)).toHaveLength(0);
    }
  });
});

describe('Excel register', () => {
  const edit = async (change: (ws: any) => void) => {
    const Excel = (await import('exceljs')).default, wb = new Excel.Workbook();
    await wb.xlsx.load((await http('coordinator', exportRoute.GET)).data); change(wb.worksheets[0]);
    const b = Buffer.from(await wb.xlsx.writeBuffer());
    return async () => { const f = new FormData(); f.append('file', new File([b], 'r.xlsx')); return (await http('coordinator', importRoute.POST, { form: f })).data; };
  };
  it('accepts edits, ignores a repeated import, and never takes a stage from Excel', async () => {
    await upload({ 'a.pdf': pick('01') });
    const send = await edit((ws) => { ws.getCell('E2').value = 'Riverbend North'; ws.getCell('I2').value = 'Won'; ws.addRow([null, 'Tender from Excel', 'XL-1', 'Town X']); });
    expect(await send()).toMatchObject({ created: 1, updated: 1, conflicts: 0 });
    expect(await tenderBy('RSC-2027-014')).toMatchObject({ location: 'Riverbend North', stage: 'pursuit' });
    expect(await send()).toMatchObject({ created: 0, updated: 0, conflicts: 0, unchanged: 2 });
  });
  it('creates a conflict when both sides changed', async () => {
    await upload({ 'a.pdf': pick('01') });
    const send = await edit((ws) => { ws.getCell('E2').value = 'From Excel'; });
    const t = await tenderBy('RSC-2027-014');
    await act('coordinator', t.id, { action: 'edit', fields: { location: 'From the app' } });
    expect(await send()).toMatchObject({ conflicts: 1, updated: 0 });
    const d = await get(t.id);
    expect(d.tender.location).toBe('From the app');
    expect(d.changes.find((c: any) => c.status === 'conflict')).toMatchObject({ origin: 'register', new_value: 'From Excel' });
  });
});

describe('Gemini connection (against a local stand-in server)', () => {
  let replies: { status: number; body?: any }[] = [], calls: any[] = [];
  const server = createServer((req, res) => { let b = ''; req.on('data', (x) => (b += x)); req.on('end', () => { calls.push({ url: req.url, key: req.headers['x-goog-api-key'], body: JSON.parse(b) }); const r = replies.length > 1 ? replies.shift()! : replies[0]; res.statusCode = r.status; res.end(JSON.stringify(r.status === 200 ? { candidates: [{ content: { parts: [{ text: typeof r.body === 'string' ? r.body : JSON.stringify(r.body) }] } }] } : { error: { message: 'x' } })); }); });
  const f = (value: string | null = null, quote: string | null = value) => ({ value, quote });
  const analysis = (over: object) => ({ category: 'new_tender', confidence: 0.9, reason: 'r', opportunities: [{ fields: { title: f('Creek Study'), reference: f('CS-1'), client: f(), publication_date: f(), closing: f(), timezone: f(), location: f(), project_type: f(), portfolio: f(), scope: f(), submission_instructions: f(), ...over }, lists: { deliverables: [], evaluation: [], qualifications: [], insurance: [], risks: [] }, requirements: [] }] });
  const judge = { criteria: [{ key: 'services', score: 95, reason: 'fit', evidence: null }], requirements: [], risks: [], gaps: [], actions: [], summary: 's' };
  beforeAll(async () => { await new Promise<void>((r) => server.listen(0, r)); });
  beforeEach(() => { process.env.GEMINI_API_KEY = 'test'; process.env.GEMINI_BASE_URL = `http://127.0.0.1:${(server.address() as any).port}`; calls = []; });
  afterAll(() => { delete process.env.GEMINI_API_KEY; delete process.env.GEMINI_BASE_URL; server.close(); });

  it('throws away a value when its quote is not in the document', async () => {
    replies = [{ status: 200, body: analysis({ client: f('Invented Council', 'Client: Invented Council'), location: f('North', 'Site: North') }) }, { status: 200, body: judge }];
    await upload({ 'a.txt': doc('Creek Study', 'CS-1', 'Site: North') });
    expect(await tenderBy('CS-1')).toMatchObject({ client: null, location: 'North', recommendation: 'Hold' });
    expect(calls[0].body.generationConfig.responseFormat.text.mimeType).toBe('APPLICATION_JSON');
    expect((await q(`select detail from audit_log where action = 'Tender registered'`))[0].detail.discarded).toEqual(['client']);
  });
  it('waits and retries after a rate limit', async () => {
    replies = [{ status: 429 }, { status: 503 }, { status: 200, body: analysis({}) }, { status: 200, body: judge }];
    const [i] = await upload({ 'a.txt': doc('Creek Study', 'CS-1') });
    expect(i.status).toBe('done');
  });
  it('keeps the file and can try again after a complete failure', async () => {
    replies = [{ status: 500 }];
    await upload({ 'a.txt': doc('Creek Study', 'CS-1') });
    for (let n = 0; n < 4; n++) await drain();
    const i = (await q('select * from intakes'))[0];
    expect(i).toMatchObject({ status: 'failed', error: expect.stringMatching(/AI service error 500/) });
    replies = [{ status: 200, body: analysis({}) }, { status: 200, body: judge }];
    await http('coordinator', intakeItem.POST, { id: i.id, json: { action: 'retry' } }); await runJobs();
    expect(await tenderBy('CS-1')).toBeTruthy();
  });
  it('drops source ids that the assistant made up', async () => {
    replies = [{ status: 200, body: { answer: 'Yes.', sources: ['S999'] } }];
    expect((await http('executive', assistant.POST, { json: { question: 'Anything?' } })).data).toMatchObject({ sources: [], unsupported: true });
  });
});

describe('rules', () => {
  const reqs = (status: any) => [{ id: '1', text: 'Licence.', mandatory: true, status }];
  const best = { criteria: ['services', 'experience', 'personnel', 'resources', 'effort', 'commercial', 'complexity', 'contract_risk'].map((key) => ({ key: key as any, score: 100, reason: '', evidence: null })), requirements: [], risks: [], gaps: [], actions: [], summary: '' };
  const t = { closing_at: new Date(Date.now() + 40 * 86_400_000) };
  it('a high score does not override a failed or unchecked mandatory requirement', () => {
    expect(score(best, t, reqs('met'), DEFAULTS)).toMatchObject({ score: 100, recommendation: 'Go' });
    const failed = score(best, t, reqs('not_met'), DEFAULTS);
    expect(failed.score).toBeGreaterThan(DEFAULTS.scoring.goAt); expect(failed.recommendation).toBe('No-Go');
    expect(score(best, t, reqs('unknown'), DEFAULTS).recommendation).toBe('Hold');
  });
  it('converts closing times with daylight saving', () => {
    expect(zonedToUtc('2027-01-20T14:00', 'Australia/Sydney').toISOString()).toBe('2027-01-20T03:00:00.000Z');
    expect(zonedToUtc('2027-07-20T14:00', 'Australia/Sydney').toISOString()).toBe('2027-07-20T04:00:00.000Z');
  });
  it('finds quotes on the right page', () => { expect(locate('hello  World', '[[page 1]]\nabc\n[[page 2]]\nHello world')).toEqual({ page: 2 }); expect(locate('missing', 'text')).toBeNull(); });
  it('the library keeps old versions and never leaves its folder', async () => {
    const sp = simulated(false);
    expect((await sp.upload('L/a.txt', Buffer.from('1'), {})).result).toBe('created');
    expect((await sp.upload('L/a.txt', Buffer.from('1'), {})).result).toBe('unchanged');
    expect((await sp.upload('L/a.txt', Buffer.from('2'), {})).result).toBe('new_version');
    await expect(sp.download('../../etc/passwd')).rejects.toThrow(/outside/);
  });
});
