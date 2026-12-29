import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { act, drain, get, http, reset, tenderBy, upload } from './helpers';
import * as item from '@/app/api/intake/[id]/route';
import * as path from '@/app/api/tenders/[id]/path/route';
import { decisionBrief } from '@/lib/brief';
import { cut } from '@/lib/brief';
import { one, pool, q } from '@/lib/db';
import { namesAnother } from '@/lib/match';
import { pathToGo } from '@/lib/path';
import { eml, tenderText } from '@/lib/samples';
import { DEFAULTS } from '@/lib/settings';

const file = (ref: string, title: string, client: string, close = '20 March 2031') => eml('Tender', tenderText({ title, ref, client, close, today: '1 March 2031', location: 'Queensland', type: 'Water', scope: 'Water master planning.', deliverables: ['Report'], must: ['Tenderers must hold ISO 9001 quality management certification.'], evaluation: ['Price 100%'], submit: 'Portal.' }));
const addendum = (ref: string, title: string, client: string) => eml(`Addendum 1 - ${ref}`, ['Addendum 1', `Tender title: ${title}`, `Reference number: ${ref}`, `Client: ${client}`, 'New closing date: 30 April 2031 at 2:00 pm AEST']);
const settle = async (id: string, json: object, who = 'coordinator') => { const r = await http(who, item.POST, { id, json }); await drain(); return r; };
beforeEach(reset);
afterAll(() => pool().end());

describe('a file that names another tender', () => {
  const A = ['AA-1', 'Cost of Living Survey', 'Western Statistics Office'] as const, B = ['BB-2', 'Regional Water Master Plan', 'Clearwater Shire Council'] as const;
  it('changes nothing until a person confirms, and can go to its own tender', async () => {
    await upload({ 'a.eml': file(...A), 'b.eml': file(...B) }); const a = await tenderBy('AA-1'), b = await tenderBy('BB-2');
    const [i] = await upload({ 'x.eml': addendum(...B) }, a.id); expect(i.status).toBe('needs_review');
    const d = await get(a.id); expect(d.tender.closing_at).toBe(a.closing_at.toISOString()); expect(d.addenda).toHaveLength(0); expect(d.documents).toHaveLength(1); expect(d.changes).toHaveLength(0);
    expect(d.held).toMatchObject([{ filename: 'x.eml', wrong: true, other: { id: b.id, code: b.code }, says: { reference: 'BB-2' } }]);
    expect((await get(a.id, 'pm')).held).toEqual([]); // only for people who may add files
    expect((await settle(i.id, { action: 'link', tenderId: b.id })).status).toBe(200);
    expect((await get(a.id)).held).toEqual([]); expect((await get(b.id)).addenda).toHaveLength(1); expect((await tenderBy('BB-2')).closing_at.toISOString()).toContain('2031-04-30');
  });
  it('is added after a person says that it does belong there', async () => {
    await upload({ 'a.eml': file(...A) }); const a = await tenderBy('AA-1'), [i] = await upload({ 'x.eml': addendum(...B) }, a.id);
    expect((await get(a.id)).held[0].other).toBeNull(); await settle(i.id, { action: 'confirm' });
    const d = await get(a.id); expect(d.held).toEqual([]); expect(d.addenda).toHaveLength(1); expect(d.tender.closing_at).toContain('2031-04-30');
  });
  it('can be registered as a tender of its own, or left out', async () => {
    await upload({ 'a.eml': file(...A) }); const a = await tenderBy('AA-1'), [i, j] = await upload({ 'x.eml': file(...B), 'y.eml': file('CC-3', 'Library Roof Repair', 'City of Eastgate') }, a.id);
    await settle(i.id, { action: 'create' }); expect(await tenderBy('BB-2')).toBeTruthy(); await settle(j.id, { action: 'dismiss' });
    expect((await get(a.id)).documents).toHaveLength(1); expect(await tenderBy('CC-3')).toBeUndefined();
  });
  it('never shows the other tender to a person who may not see it', async () => {
    await upload({ 'a.eml': file(...A), 'b.eml': file(...B) }); const a = await tenderBy('AA-1'), b = await tenderBy('BB-2');
    await q(`update tenders set confidential = true where id = $1`, [b.id]); await upload({ 'x.eml': addendum(...B) }, a.id);
    const p = DEFAULTS.permissions; await q(`insert into settings (key, value) values ('permissions', $1)`, [JSON.stringify({ ...p, 'tender.confidential': ['executive'] })]);
    const h = (await get(a.id)).held[0]; expect(h.other).toBeNull(); expect(JSON.stringify(h)).not.toContain(b.id);
  });
  it('is judged with care', () => {
    const t = { reference: 'AA-1', title: 'Cost of Living Survey', client: 'Western Statistics Office' };
    expect(namesAnother({ reference: 'aa 1', title: 'Something else', client: 'Other' }, t, true)).toBe(false);
    expect(namesAnother({ reference: 'DOC-9', title: 'Site inspection report', client: 'Western Statistics Office' }, t, false)).toBe(false);
    expect(namesAnother({ reference: 'AA-9', title: 'Road Safety Audit', client: 'Western Statistics Office' }, t, true)).toBe(true);
    expect(namesAnother({ title: 'Riverbend Plan' }, t, true)).toBe(false); expect(namesAnother({}, t, true)).toBe(false);
  });
});

describe('Path to Go', () => {
  const keys = ['services', 'experience', 'personnel', 'resources', 'effort', 'commercial', 'complexity', 'contract_risk'];
  const a = (n: number | null, over: Record<string, number | null> = {}) => ({ criteria: keys.map((key) => ({ key, by: 'provider', score: key in over ? over[key] : n, reason: '' })) });
  const t = (days = 40) => ({ closing_at: new Date(Date.now() + days * 86_400_000) }) as any, r = (status: string, id = 'r1', mandatory = true) => ({ id, text: 'Hold ISO 9001.', mandatory, status }) as any;
  it('starts with the mandatory requirements and then finds the points that are missing', () => {
    const p = pathToGo(a(80), t(), [r('not_met')], DEFAULTS); expect(p).toMatchObject({ state: 'open', now: { advice: 'No-Go' }, then: { advice: 'Go' } }); expect(p.steps.map((x) => x.id)).toEqual(['r:r1']);
    const low = pathToGo(a(55, { experience: 20 }), t(), [r('met')], DEFAULTS); expect(low.state).toBe('open'); expect(low.steps[0].id).toBe('c:experience'); expect(low.steps.every((x) => Number(x.to) <= 90)).toBe(true); expect(low.then.score!).toBeGreaterThanOrEqual(70);
    // Without the last step it would not be enough, so no step is there for nothing.
    expect(low.calc(low.steps.slice(0, -1)).recommendation).not.toBe('Go');
  });
  it('asks for judgements that are missing, and says when Go is not in reach', () => {
    const p = pathToGo(a(null, { services: 90 }), t(), [r('met')], DEFAULTS); expect(p.steps.some((x) => x.from === 'Not judged')).toBe(true); expect(p.then.advice).toBe('Go');
    expect(pathToGo(a(80), t(-1), [r('met')], DEFAULTS).state).toBe('late'); expect(pathToGo(a(90), t(), [r('met')], DEFAULTS).state).toBe('go');
    const none = pathToGo(a(80), t(), [], DEFAULTS); expect(none.state).toBe('far'); expect(none.why).toMatch(/not known yet/);
    expect(pathToGo(a(10), t(1), [r('met')], { ...DEFAULTS, scoring: { ...DEFAULTS.scoring, goAt: 99 } }).state).toBe('far');
  });
  it('calculates for the page without saving anything, and only for people who may see the tender', async () => {
    await upload({ 'a.eml': file('PG-1', 'Road Bridge Study', 'Silver Council') }); const x = await tenderBy('PG-1'), before = JSON.stringify(await one('select * from tenders where id = $1', [x.id]));
    const p = (await http('pm', path.GET, { id: x.id })).data; expect(p.steps.length).toBeGreaterThan(0); expect(p.then.advice).toBe('Go');
    expect((await http('pm', path.GET, { id: x.id, query: '?with=' })).data.then).toEqual(p.now); expect((await http('pm', path.GET, { id: x.id, query: '?with=nonsense' })).data.then).toEqual(p.now);
    expect(JSON.stringify(await one('select * from tenders where id = $1', [x.id]))).toBe(before);
    await act('coordinator', x.id, { action: 'confidential', value: true }); expect((await http('pm', path.GET, { id: x.id })).status).toBe(404);
  });
});

describe('the decision brief', () => {
  it('brings the saved facts together and warns about open points', async () => {
    await upload({ 'a.eml': file('DB-1', 'Road Bridge Study', 'Silver Council') }); const t = await tenderBy('DB-1'), who = (await one(`select id, email, name, role, portfolio from users where role = 'executive'`)) as any;
    let b = await decisionBrief(who, t.id); expect(b).toMatchObject({ ask: 'Should we pursue this tender?', must: { all: 1, met: 1 }, warnings: [], decisions: [] }); expect(b.source).toMatch(/a\.eml/); expect(b.path!.steps.length).toBeLessThanOrEqual(4);
    await upload({ 'x.eml': addendum('DB-1', 'Road Bridge Study', 'Silver Council') }, t.id); await act('leader', t.id, { action: 'pursuit', decision: 'pursue', comments: 'Good fit.' });
    b = await decisionBrief(who, t.id); expect(b.ask).toBe('Go or No-Go?'); expect(b.warnings.join()).toMatch(/addendum/); expect(b.decisions).toMatchObject([{ kind: 'pursuit', decision: 'pursue', comments: 'Good fit.' }]);
    expect(cut('one two three four', 12)).toBe('one two…'); expect(cut('short', 12)).toBe('short');
    await q('update tenders set confidential = true where id = $1', [t.id]); await expect(decisionBrief({ ...who, role: 'project_manager' }, t.id)).rejects.toThrow(/not found/);
  });
});
