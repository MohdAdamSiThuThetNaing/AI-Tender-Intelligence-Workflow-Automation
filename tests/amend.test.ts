import { createServer } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { act, get, reset, tenderBy, upload } from './helpers';
import { pool, q } from '@/lib/db';
import { outdated, withChanges } from '@/lib/changed';
import { closingDates, otherClosing } from '@/lib/closing';
import { coversInsurance, sameStatement } from '@/lib/text';
import { addendumNo, baseRef, findMatch, names } from '@/lib/match';

const rfp = (ref: string, title: string) => Buffer.from(`Tender title: ${title}\nReference number: ${ref}\nClient: Harbour Shire Council\nClosing date: 25 January 2027 at 2:00 pm AWST\n\nMandatory requirements\n- Tenderers must hold ISO 9001 certification.`);
const add = (no: number, date: string, ref = 'RFP-SIM-WA-2701') => Buffer.from(`Addendum ${no}\nTender title: Precinct business case\nReference number: ${ref}\nClient: Harbour Shire Council\nNew closing date: ${date} at 2:00 pm AWST`);

describe('an addendum finds its tender', () => {
  beforeAll(async () => { await reset(); await upload({ 'a.txt': rfp('RFP-SIM-WA-2701', 'Precinct business case'), 'b.txt': rfp('RFP-SIM-WA-27011', 'Water tower survey') }); });

  it('knows that "RFP-7 / ADD-01" is an amendment of RFP-7', () => {
    for (const x of ['RFP-SIM-WA-2701 / ADD-01', 'RFP-SIM-WA-2701 Addendum 2', 'RFP-SIM-WA-2701-ADD-01', 'RFP-SIM-WA-2701 (Amendment No. 1)', 'RFP-SIM-WA-2701']) expect(baseRef(x)).toBe('RFP-SIM-WA-2701');
    expect(baseRef('ADD-2027-5')).toBe('ADD-2027-5');
    expect(names('This changes RFP SIM WA 2701 / ADD-01.', 'RFP-SIM-WA-2701')).toBe(true);
    expect(names('This changes RFP-SIM-WA-27011.', 'RFP-SIM-WA-2701')).toBe(false);
    expect(names('On page 12 of 40', '12')).toBe(false);
    expect([addendumNo('[[page 1]]\nRFP-1 / ADD-02 | Tender amendment\nas amended by ADD-01', 'x.pdf'), addendumNo('', 'Survey_Addendum_01.pdf'), addendumNo('Additional 5 pages', 'x.pdf')]).toEqual([2, 1, null]);
  });
  it('finds it whatever the AI returns: a longer number, or only the heading of the addendum', async () => {
    const text = 'RFP-SIM-WA-2701 / ADD-01 | Tender amendment', find = (o: object) => findMatch(undefined, { hashes: ['x'], ...o });
    expect((await find({ reference: 'RFP-SIM-WA-2701 / ADD-01', title: 'Closing date extension', client: 'Harbour Shire Council' }))?.tender.reference).toBe('RFP-SIM-WA-2701');
    expect(await find({ title: 'Closing date extension', text })).toMatchObject({ certain: true, tender: { reference: 'RFP-SIM-WA-2701' } });
    expect(await find({ reference: 'ADD-01', text })).toMatchObject({ certain: true, tender: { reference: 'RFP-SIM-WA-2701' } });
    expect(await find({ title: 'Closing date extension', text: 'RFP-SIM-WA-2701 and RFP-SIM-WA-27011' })).toBeNull();
    expect(await find({ title: 'Closing date extension', text: 'RFP-SIM-QLD-9' })).toBeNull();
  });
  it('does not let an older addendum bring back an old date', async () => {
    const closing = async () => (await tenderBy('RFP-SIM-WA-2701')).closing_at.toISOString();
    await upload({ 'add2.txt': add(2, '3 February 2027') }); expect(await closing()).toBe('2027-02-03T06:00:00.000Z');
    await upload({ 'add1.txt': add(1, '1 February 2027') }); expect(await closing()).toBe('2027-02-03T06:00:00.000Z');
    expect((await q(`select new_value from changes where field = 'closing' and status = 'conflict'`)).map((x) => x.new_value)).toEqual(['2027-02-01T06:00:00.000Z']);
    await upload({ 'add3.txt': add(3, '5 February 2027') }); expect(await closing()).toBe('2027-02-05T06:00:00.000Z');
    expect((await q('select 1 from tenders')).length).toBe(2);
  });
});

describe('files that arrive in the wrong order', () => {
  beforeAll(() => reset());
  it('reads waiting addenda again, in their own order, as soon as the tender is registered', async () => {
    await upload({ 'x_Addendum_02.txt': add(2, '3 February 2027') }); await upload({ 'x_Addendum_01.txt': add(1, '1 February 2027') }); await upload({ 'other_Addendum_01.txt': add(1, '9 February 2027', 'RFP-SIM-NT-9999') });
    expect((await q('select status from intakes')).map((x) => x.status)).toEqual(['needs_review', 'needs_review', 'needs_review']);
    await upload({ 'rfp.txt': rfp('RFP-SIM-WA-2701', 'Precinct business case') });
    expect((await tenderBy('RFP-SIM-WA-2701')).closing_at.toISOString()).toBe('2027-02-03T06:00:00.000Z');
    expect(await q('select filename, status from intakes order by filename')).toMatchObject([{ filename: 'other_Addendum_01.txt', status: 'needs_review' }, { filename: 'rfp.txt', status: 'done' }, { filename: 'x_Addendum_01.txt', status: 'done' }, { filename: 'x_Addendum_02.txt', status: 'done' }]);
    expect((await q(`select 1 from changes where status = 'conflict'`)).length).toBe(0);
    expect((await q('select 1 from tenders')).length).toBe(1);
  });
});

describe('what an addendum changes', () => {
  const f = (value: string | null = null, quote = value) => ({ value, quote }), prompts: string[] = [];
  const RFP = 'Price survey\nSV-2027-06\nStatistics Office\nIssued 11 January 2027\nCloses 10 February 2027, 2:30 pm AWST\nTotal fee not exceeding AUD 260,000 excluding GST\nCommit to 12 Apr-23 May 2027 collection window\nHold ISO 9001\nMethodology 35%\nThree workshops';
  const ADD = 'SV-2027-06 / ADD-01\nPrice survey\nStatistics Office\nIssued 26 January 2027\nTotal fee not exceeding AUD 280,000 excluding GST\n12 April-30 May 2027 inclusive\nMethodology 30%\nFour workshops';
  const fields = (o: object) => ({ title: f('Price survey'), reference: f('SV-2027-06'), client: f('Statistics Office'), publication_date: f(), closing: f(), timezone: f(), location: f(), project_type: f(), portfolio: f(), scope: f(), submission_instructions: f(), ...o });
  const lists = (evaluation: string[], deliverables: string[]) => { const l = (x: string[]) => x.map((text) => ({ text, quote: text })); return { evaluation: l(evaluation), deliverables: l(deliverables), qualifications: [], insurance: [], risks: [] }; };
  const need = (text: string) => ({ text, quote: text, category: 'other', mandatory: true });
  const reply = (p: string) => p.startsWith('Compare') ? { criteria: [], requirements: [], risks: [], gaps: [], actions: [], summary: '' }
    : p.includes('SV-2027-05') ? { category: 'new_tender', confidence: 1, reason: 'r', opportunities: [{ fields: fields({ title: f('Inlet health plan'), reference: f('SV-2027-05'), client: f(), closing: f('2027-02-26T15:00', 'no later than 26 February 2027, 3:00 pm AEDT') }), lists: lists([], []), requirements: [], amendments: [] }] }
    : p.includes('SV-2027-04') ? { category: 'new_tender', confidence: 1, reason: 'r', opportunities: [{ fields: fields({ title: f('Street market study'), reference: f('SV-2027-04'), client: f() }), lists: { ...lists([], []), insurance: [need('Professional indemnity AUD 5m and public liability AUD 10m')], qualifications: [need('Hold ISO 9001'), need('Two market studies within five years'), need('A local office is desirable')] }, requirements: [need('Hold ISO 9001')], amendments: [] }] }
    : p.includes('ADD-01') ? { category: 'addendum', confidence: 1, reason: 'r', opportunities: [{ fields: fields({ reference: f('SV-2027-06 / ADD-01'), publication_date: f('2027-01-26', '26 January 2027') }), lists: lists(['Methodology 30%'], ['Four workshops']), requirements: [need('Total fee not exceeding AUD 280,000 excluding GST')],
      amendments: [{ what: 'M05 collection window', before: '12 April-23 May 2027 inclusive', after: '12 April-30 May 2027 inclusive', quote: '12 April-30 May 2027 inclusive' }, { what: 'Invented', before: null, after: 'Free lunch', quote: 'Lunch is free' }] }] }
      : { category: 'new_tender', confidence: 1, reason: 'r', opportunities: [{ fields: fields({ publication_date: f('2027-01-11', '11 January 2027'), closing: f('2027-02-10T14:30', '10 February 2027, 2:30 pm AWST') }), lists: lists(['Methodology 35%'], ['Three workshops']), requirements: [need('Total fee not exceeding AUD 260,000 excluding GST'), need('Commit to 12 Apr-23 May 2027 collection window'), need('Hold ISO 9001')], amendments: [] }] };
  const server = createServer((req, res) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { const p = JSON.parse(b).contents[0].parts[0].text; prompts.push(p); res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply(p)) }] } }] })); }); });
  beforeAll(async () => { await reset(); await new Promise<void>((r) => server.listen(0, r)); process.env.GEMINI_API_KEY = 'x'; process.env.GEMINI_BASE_URL = `http://127.0.0.1:${(server.address() as any).port}`; await upload({ 'rfp.txt': Buffer.from(RFP) }); await upload({ 'Survey_Addendum_01.txt': Buffer.from(ADD) }); });
  afterAll(async () => { delete process.env.GEMINI_API_KEY; delete process.env.GEMINI_BASE_URL; server.close(); await pool().end(); });

  it('does not take another number for a repeat', () => {
    expect(sameStatement('Total fee not exceeding AUD 260,000', 'Total fee not exceeding AUD 280,000')).toBe(false);
    expect(sameStatement('Total fee not exceeding AUD 260,000', 'Total fee not exceeding AUD 260 000.')).toBe(true);
    expect(sameStatement('Risk and data governance 10%', 'Risk and data governance 15%')).toBe(false);
  });
  it('records every change, and marks the old rules for a new check', async () => {
    const [x] = await q('select * from addenda'), t = await tenderBy('SV-2027-06');
    expect(x.added.map((r: any) => r.text)).toEqual(['Total fee not exceeding AUD 280,000 excluding GST']);
    expect(x.items.map((i: any) => i.text)).toEqual(['M05 collection window: 12 April-30 May 2027 inclusive', 'Four workshops', 'Methodology 30%']); // the invented one has no source, so it is left out
    expect(x.recheck.map((r: any) => r.text).sort()).toEqual(['Commit to 12 Apr-23 May 2027 collection window', 'Total fee not exceeding AUD 260,000 excluding GST']);
    expect(t.publication_date).toBe('2027-01-11');
    expect(await q(`select 1 from changes where status = 'conflict'`)).toEqual([]);
  });
  it('takes a replaced requirement out of the work when a person confirms it, and can bring it back', async () => {
    const t = await tenderBy('SV-2027-06'), [x] = await q('select * from addenda'), id = (s: string) => x.recheck.find((r: any) => r.text.includes(s)).id;
    const list = async () => (await get(t.id)).requirements.map((r: any) => r.text).sort(), before = await list();
    const press = (s: string, undo = false, who = 'coordinator') => act(who, t.id, { action: 'replace_requirement', addendumId: x.id, requirementId: id(s), undo });
    expect((await press('260,000', false, 'pm')).status).toBe(403);
    const iso = (await q(`select id from requirements where text = 'Hold ISO 9001'`))[0].id; // the addendum does not touch it, so it cannot be dropped this way
    expect((await act('coordinator', t.id, { action: 'replace_requirement', addendumId: x.id, requirementId: iso })).status).toBe(400);

    expect((await press('260,000')).status).toBe(200); expect((await press('260,000')).status).toBe(409);
    expect(await list()).toEqual(['Commit to 12 Apr-23 May 2027 collection window', 'Hold ISO 9001', 'Total fee not exceeding AUD 280,000 excluding GST']);
    expect((await press('23 May')).status).toBe(200); // the addendum named this change but added no requirement, so the new rule is added with its source
    expect(await list()).toEqual(['Hold ISO 9001', 'M05 collection window: 12 April-30 May 2027 inclusive', 'Total fee not exceeding AUD 280,000 excluding GST']);
    const d = await get(t.id), added = d.requirements.find((r: any) => r.text.startsWith('M05'));
    expect(added).toMatchObject({ mandatory: true, quote: '12 April-30 May 2027 inclusive', filename: 'Survey_Addendum_01.txt' });
    expect(d.replaced.length).toBe(2);
    expect(JSON.stringify(d.assessment.actions)).not.toMatch(/260,000|23 May/);
    expect(prompts.filter((p) => p.startsWith('Compare')).at(-1)).not.toContain('Total fee not exceeding AUD 260,000');
    expect(d.audit.filter((a: any) => a.action === 'Requirement replaced').length).toBe(2);

    await press('23 May', true); await press('260,000', true);
    expect(await list()).toEqual(before);
    expect((await get(t.id)).replaced).toEqual([]);
  });
  it('tells the Analyst what was replaced', () => { const p = prompts.filter((x) => x.startsWith('Compare')).at(-1)!; expect(p).toContain('"before":"12 April-23 May 2027 inclusive","now":"12 April-30 May 2027 inclusive"'); });
  it('warns when one document states two closing dates, and uses the earlier one until a person decides', async () => {
    const text = 'Inlet health plan\nSV-2027-05\nTenders close: 24 February 2027, 3:00 pm AEDT\nQuestions close 10 February 2027\nResponses must be received no later\nthan 26 February 2027, 3:00 pm AEDT.\nDraft plan, 30 July 2027';
    expect(closingDates(text).map((x) => x.value)).toEqual(['2027-02-24T15:00', '2027-02-26T15:00']);
    expect(closingDates('The earlier closing date of 12 February 2027 no longer applies. Practical completion is due on 29 October 2027.')).toEqual([]);
    expect(otherClosing('2027-02-24T15:00', ['Closing date: 24 February 2027'])).toBeNull();
    await upload({ 'inlet.txt': Buffer.from(text) });
    const t = await tenderBy('SV-2027-05'), two = (await get(t.id)).changes.filter((c: any) => c.status === 'conflict');
    expect(t.closing_at.toISOString()).toBe('2027-02-24T04:00:00.000Z');
    expect(two).toMatchObject([{ field: 'closing', filename: 'inlet.txt' }]);
    expect(new Date(two[0].new_value).toISOString()).toBe('2027-02-26T04:00:00.000Z');
    expect((await act('coordinator', t.id, { action: 'resolve_change', changeId: two[0].id, accept: true })).status).toBe(200);
    expect((await tenderBy('SV-2027-05')).closing_at.toISOString()).toBe('2027-02-26T04:00:00.000Z');
  });
  it('shows the new date beside a list entry that an addendum changed', () => {
    const d3 = 'D3 Completed collection and raw dataset (Due 4 Jun 2027, 25% fee)', by = (what: string, before: string, after: string) => ({ list: 'amendment', what, before, after });
    expect(outdated(d3, by('Part D - D3 milestone date', '4 Jun 2027', ''))).toBe(true);
    expect(outdated('D4 Report (Due 4 Jun 2027)', by('Part D - D3 milestone date', '4 Jun 2027', ''))).toBe(false);
    expect(outdated('D3 Dataset (Due 14 Jun 2027)', by('D3 milestone date', '4 Jun 2027', ''))).toBe(false);
    expect(outdated('Price and value for money (15%)', by('Technical methodology weight', '15%', ''))).toBe(false);
    const x = withChanges({ deliverables: [{ text: d3, filename: 'rfp.pdf' }], evaluation: [{ text: 'Technical methodology (35%)', filename: 'rfp.pdf' }] }, [
      { filename: 'x_Addendum_02.pdf', items: [by('D3 date', '11 Jun 2027', '18 Jun 2027')] }, { filename: 'x_Addendum_01.pdf', items: [by('D3 milestone date', '4 Jun 2027', '11 Jun 2027'), by('Technical methodology weight', '35%', '30%')] }]);
    expect(x.deliverables[0]).toMatchObject({ text: d3, now: { after: '18 Jun 2027', file: 'x_Addendum_02.pdf' } });
    expect(x.evaluation[0].now.after).toBe('30%');
  });
  it('never loses an insurance or a qualification that the AI put only in its list', async () => {
    const whole = 'Professional indemnity AUD 5m and public liability AUD 10m by commencement';
    expect(coversInsurance(whole, 'Professional indemnity insurance $5 million')).toBe(true);
    expect(coversInsurance(whole, 'Professional indemnity AUD 5,000,000')).toBe(true);
    expect(coversInsurance(whole, 'Professional indemnity AUD 10m, cyber AUD 5m')).toBe(false);
    expect(coversInsurance('Professional indemnity AUD 2m', 'Professional indemnity AUD 5m')).toBe(false);
    expect(coversInsurance('Fee must not exceed AUD 120,000', 'Workers compensation insurance')).toBe(false);

    await upload({ 'lost.txt': Buffer.from('Street market study\nSV-2027-04\nProfessional indemnity AUD 5m and public liability AUD 10m\nHold ISO 9001\nTwo market studies within five years\nA local office is desirable') });
    const d = await get((await tenderBy('SV-2027-04')).id);
    expect(d.requirements.map((r: any) => [r.text, r.category, r.mandatory]).sort()).toEqual([
      ['A local office is desirable', 'experience', false], ['Hold ISO 9001', 'other', true], ['Professional indemnity AUD 5m and public liability AUD 10m', 'insurance', true], ['Two market studies within five years', 'experience', true]]);
    expect(d.requirements.every((r: any) => r.quote && r.filename === 'lost.txt')).toBe(true);
  });
});
