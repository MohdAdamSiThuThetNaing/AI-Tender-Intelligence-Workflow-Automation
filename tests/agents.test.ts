import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act, drain, get, http, reset, tenderBy, upload } from './helpers';
import * as agent from '@/app/api/agents/[id]/route';
import * as agents from '@/app/api/agents/route';
import * as assistant from '@/app/api/assistant/route';
import { pool, q } from '@/lib/db';
import { plain } from '@/lib/label';
import { eml, tenderText } from '@/lib/samples';

const water = (ref = 'AG-1') => eml('Tender', tenderText({ title: `Water Plan ${ref}`, ref, client: 'Silver Council', close: '20 March 2031', today: '1 March 2031', location: 'Queensland', type: 'Water', scope: 'Water master planning.', deliverables: ['Report'], must: ['Tenderers must hold ISO 9001 quality management certification.'], evaluation: ['Price 100%'], submit: 'Portal.' }));
const view = async (who = 'admin') => (await http(who, agents.GET)).data;
const set = (who: string, id: string, json: object) => http(who, agent.POST, { id, json });
const askIt = (who: string, question = 'Which tenders are waiting for approval?') => http(who, assistant.POST, { json: { question } });
beforeEach(reset);
afterAll(() => pool().end());

describe('names on the screens', () => {
  it('never show the model or the supplier', () => {
    for (const t of ['Gemini (gemini-3.5-flash)', 'Gemini error 404. models/gemini-3.5-flash is not found.', 'The Gemini usage limit was reached.', 'Gemini could not be reached.']) expect(plain(t)).not.toMatch(/gemini/i);
    expect(plain('Gemini (gemini-3.5-flash)')).toBe('AI'); expect(plain('Rules, no AI')).toBe('Rules, no AI');
  });
});

describe('three agents', () => {
  it('record their own work, one after the other', async () => {
    await upload({ 'a.eml': water() }); await askIt('pm');
    const d = await view(), t = await tenderBy('AG-1');
    expect(d.runs.map((r: any) => [r.agent, r.status])).toEqual([['assistant', 'done'], ['analyst', 'done'], ['watcher', 'done']]);
    const [ask, judge, read] = d.runs;
    expect(read.summary).toMatch(/New tender.*Registered as TND-/); expect(read.tenders[0].id).toBe(t.id); expect(judge.summary).toMatch(/Hold|Go/); expect(ask.label).not.toMatch(/waiting/);
    expect(d.agents.map((a: any) => [a.id, a.day, a.waiting])).toEqual([['watcher', 1, 0], ['analyst', 1, 0], ['assistant', 1, 0], ['improver', 0, 0]]);
    expect(await q('select 1 from decisions')).toHaveLength(0); expect(t.stage).toBe('pursuit');
  });
  it('can be paused without losing work or stopping the others', async () => {
    expect((await set('coordinator', 'analyst', { action: 'switch', enabled: false })).status).toBe(403);
    expect((await set('admin', 'analyst', { action: 'switch', enabled: false })).status).toBe(200);
    await upload({ 'a.eml': water() });
    let t = await tenderBy('AG-1'); expect(t).toMatchObject({ stage: 'identified', recommendation: null });
    expect((await view()).agents[1]).toMatchObject({ enabled: false, waiting: 1 }); expect(await get(t.id)).toMatchObject({ analystPaused: true, busy: false });
    await set('admin', 'watcher', { action: 'switch', enabled: false }); await upload({ 'b.eml': water('AG-2') }); expect(await tenderBy('AG-2')).toBeUndefined();
    await set('admin', 'analyst', { action: 'switch', enabled: true }); await drain(); t = await tenderBy('AG-1'); expect(t.recommendation).toBeTruthy(); expect(await tenderBy('AG-2')).toBeUndefined();
    await set('admin', 'watcher', { action: 'switch', enabled: true }); await drain(); expect((await tenderBy('AG-2')).recommendation).toBeTruthy();
    await set('admin', 'assistant', { action: 'switch', enabled: false }); const r = await askIt('pm'); expect(r.status).toBe(409); expect(r.data.error.message).toMatch(/paused/);
    expect((await q(`select count(*)::int as n from audit_log where action ~ 'paused|turned on'`))[0].n).toBe(5);
  });
  it('can be tested without registering anything', async () => {
    for (const id of ['watcher', 'analyst', 'assistant']) expect((await set('admin', id, { action: 'test' })).data.result.length).toBeGreaterThan(0);
    expect(Object.fromEntries((await set('admin', 'watcher', { action: 'test' })).data.result)).toMatchObject({ 'Kind of file': 'New tender', 'Requirements found': '2 of 2' });
    expect(Object.fromEntries((await set('admin', 'analyst', { action: 'test' })).data.result)).toMatchObject({ Advice: 'No-Go' });
    expect(await q('select 1 from tenders')).toHaveLength(0); expect((await view()).agents[0].day).toBe(0);
    expect((await view('executive')).runs).toHaveLength(0); expect((await set('coordinator', 'watcher', { action: 'test' })).status).toBe(403); expect((await set('admin', 'other', { action: 'test' })).status).toBe(404);
  });
  it('show each person only the work that they may see', async () => {
    await upload({ 'a.eml': water(), 'lunch.eml': eml('Lunch', ['Lunch is at noon.']) }); const t = await tenderBy('AG-1');
    await askIt('coordinator'); expect((await view('pm')).runs.map((r: any) => r.agent)).toEqual(['analyst', 'watcher']); // no question of others, no ordinary email
    await act('coordinator', t.id, { action: 'confidential', value: true });
    expect(JSON.stringify((await view('pm')).runs)).toBe('[]'); expect((await view('executive')).runs.length).toBeGreaterThan(0);
    expect((await http(null, agents.GET)).status).toBe(401);
  });
});

describe('models (against a local stand-in for Gemini)', () => {
  let urls: string[] = [], fail = false;
  const f = (value: string | null = null) => ({ value, quote: value });
  const none = Object.fromEntries(['title', 'reference', 'client', 'publication_date', 'closing', 'timezone', 'location', 'project_type', 'portfolio', 'scope', 'submission_instructions'].map((k) => [k, f()]));
  const server = createServer((req, res) => { let b = ''; req.on('data', (x) => (b += x)); req.on('end', () => {
    urls.push(req.url!); const p = JSON.parse(b).contents[0].parts[0].text as string;
    const out = p.startsWith('Classify') ? { category: 'new_tender', confidence: 1, reason: 'r', opportunities: [{ fields: { ...none, title: f('Creek Study'), reference: f('CS-9') }, lists: { deliverables: [], evaluation: [], qualifications: [], insurance: [], risks: [] }, requirements: [] }] }
      : p.startsWith('Compare') ? { criteria: [], requirements: [], risks: [], gaps: [], actions: [], summary: 's' } : { answer: 'Yes.', sources: ['S1'] };
    res.writeHead(fail ? 400 : 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(fail ? { error: { message: 'model not found' } } : { candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, thoughtsTokenCount: 5 } })); }); });
  beforeAll(async () => { await new Promise<void>((r) => server.listen(0, r)); });
  beforeEach(() => { urls = []; fail = false; process.env.GEMINI_API_KEY = 'test'; process.env.GEMINI_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
  afterAll(() => { delete process.env.GEMINI_API_KEY; delete process.env.GEMINI_BASE_URL; server.close(); });

  it('lets each agent use its own model and counts its tokens', async () => {
    await set('admin', 'watcher', { action: 'model', model: 'fast-model' }); await set('admin', 'analyst', { action: 'model', model: 'careful-model' });
    await upload({ 'a.txt': Buffer.from('Creek Study\nCS-9') }); await askIt('admin');
    expect(urls.map((u) => u.match(/models\/([^:]+)/)![1])).toEqual(['fast-model', 'careful-model', expect.stringMatching(/^gemini-/)]);
    const d = await view(); expect(d.agents[0]).toMatchObject({ provider: 'Gemini (fast-model)', tokens: 125 }); expect(d.runs.find((r: any) => r.agent === 'analyst')).toMatchObject({ provider: 'Gemini (careful-model)', tokens_in: 100, tokens_out: 25 });
  });
  it('refuses a model name that is not a name', async () => {
    expect((await set('admin', 'watcher', { action: 'model', model: '../../evil?x=' })).status).toBe(400);
  });
  it('writes down why a run failed', async () => {
    fail = true; await upload({ 'a.txt': Buffer.from('Creek Study\nCS-9') });
    expect((await view()).runs[0]).toMatchObject({ agent: 'watcher', status: 'failed', error: expect.stringMatching(/model not found/) }); expect((await view()).agents[0]).toMatchObject({ failed: 1, waiting: 1 });
    expect((await set('admin', 'watcher', { action: 'test' })).status).toBe(503);
  });
});
