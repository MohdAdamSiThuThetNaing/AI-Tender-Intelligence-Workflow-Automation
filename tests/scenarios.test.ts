import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { act, drain, get, http, reset, tenderBy, upload } from './helpers';
import * as folderRoute from '@/app/api/tenders/[id]/folder/route';
import * as assistant from '@/app/api/assistant/route';
import * as tenders from '@/app/api/tenders/route';
import * as settings from '@/app/api/settings/route';
import { pool, q } from '@/lib/db';
import { buildSamples } from '@/lib/samples';
import { DEFAULTS } from '@/lib/settings';

let S: Record<string, Buffer>;
const file = (n: string) => { const k = Object.keys(S).find((x) => x.startsWith(n))!; return { [k]: S[k] }; };
const folder = (p: string) => join(process.env.SHAREPOINT_SIM_DIR!, p);
const count = async () => (await q('select count(*)::int as n from tenders'))[0].n;
const ask = (who: string, question: string, tenderId?: string) => http(who, assistant.POST, { json: { question, tenderId } });

beforeAll(async () => { await reset(); S = await buildSamples(); });
afterAll(() => pool().end());

/** The 16 mandatory demonstration scenarios from the brief, in order, through the real API routes. */
describe('demonstration scenarios', () => {
  let water: any;

  it('1. registers a tender from a document, with a source for each value', async () => {
    const [i] = await upload(file('01'));
    expect(i).toMatchObject({ status: 'done', category: 'new_tender' });
    water = await tenderBy('RSC-2027-014');
    expect(water).toMatchObject({ title: 'Riverbend Water Master Plan Update', client: 'Riverbend Shire Council', portfolio: 'Water', timezone: 'Australia/Brisbane', closing_has_time: true, stage: 'pursuit' });
    expect(new Date(water.closing_at).getUTCHours()).toBe(4); // 2 pm in Brisbane
    expect(water.evidence.client).toMatchObject({ quote: 'Client: Riverbend Shire Council', page: 1 });
    expect((await get(water.id)).requirements.filter((r: any) => r.mandatory)).toHaveLength(4); // three under Mandatory requirements, and the professional indemnity under Insurance
  });

  it('2. registers an opportunity before its documents, then completes it when they arrive', async () => {
    const r = await http('leader', tenders.POST, { json: { title: 'Coastal Stormwater Asset Management Plan', client: 'Coastal Council' } });
    expect(r.status).toBe(201);
    await drain();
    expect((await get(r.data.id)).assessment.missing).toContain('Closing date');
    const n = await count();
    await upload(file('06'));
    expect(await count()).toBe(n);
    const d = await get(r.data.id);
    expect(d.tender.reference).toBe('CC-T-551');
    expect(d.tender.closing_at).toBeTruthy();
    expect(d.documents).toHaveLength(2);
  });

  it('3. creates five records from an email with five opportunities', async () => {
    const n = await count();
    const [i] = await upload(file('03'));
    expect(i.category).toBe('digest');
    expect(await count()).toBe(n + 5);
    expect((await tenderBy('MC-22-7')).client).toBe('Mill Creek Council');
  });

  it('4. detects duplicates: another file for the same tender, and the same file again', async () => {
    const n = await count();
    const [a] = await upload(file('02'));
    expect(a.result[0]).toMatchObject({ outcome: 'duplicate', tenderId: water.id });
    const [b] = await upload(file('01'));
    expect(b.result[0].note).toMatch(/Nothing was changed/);
    expect(await count()).toBe(n);
  });

  it('5. applies an addendum to the existing tender', async () => {
    const n = await count(), before = await tenderBy('RSC-2027-014');
    const [i] = await upload(file('04'));
    expect(i.category).toBe('addendum');
    expect(await count()).toBe(n);
    const d = await get(water.id);
    expect((+new Date(d.tender.closing_at) - +before.closing_at) / 86_400_000).toBe(10);
    expect(d.changes.find((c: any) => c.field === 'closing')).toMatchObject({ origin: 'addendum', status: 'applied' });
    expect(d.requirements.some((r: any) => /Addendum 1/.test(r.text))).toBe(true);
  });

  it('6. a failed mandatory requirement always means No-Go', async () => {
    await upload(file('05'));
    const d = await get((await tenderBy('HPA-88120')).id);
    expect(d.requirements.find((r: any) => /licence/.test(r.text)).status).toBe('not_met');
    expect(d.assessment.recommendation).toBe('No-Go');
    expect(d.assessment.explanation).toMatch(/mandatory requirement/);
  });

  it('7. records an initial Pursue decision', async () => {
    expect((await act('leader', water.id, { action: 'pursuit', decision: 'pursue' })).status).toBe(200);
    expect((await get(water.id)).tender).toMatchObject({ stage: 'administration', pursuit_decision: 'pursue', formal_decision: null });
  });

  it('8. creates and fills the folder, and repeating it changes nothing', async () => {
    await act('coordinator', water.id, { action: 'create_folder' });
    const t = await tenderBy('RSC-2027-014');
    expect(t.sync_status).toBe('synced');
    expect(readdirSync(folder(t.folder_path)).sort()).toEqual(['Addenda', 'Approvals', 'Assessment', 'Original Documents']);
    const files = () => readdirSync(folder(`${t.folder_path}/Original Documents`)).filter((x) => !x.startsWith('.')).sort();
    const before = files();
    expect(before).toHaveLength(2);
    await act('coordinator', water.id, { action: 'create_folder' });
    await act('coordinator', water.id, { action: 'edit', fields: { title: 'Riverbend Water Master Plan' } });
    await act('coordinator', water.id, { action: 'create_folder' });
    expect(files()).toEqual(before);
    expect(readdirSync(folder('Proposals/Go-No-Go'))).toHaveLength(1);
    // The Folder tab shows the same folders and files, and links each file to its document.
    const shown = (await http('reviewer', folderRoute.GET, { id: water.id })).data;
    expect(shown.items.map((x: any) => x.name)).toEqual(['Addenda', 'Approvals', 'Assessment', 'Original Documents']);
    const originals = shown.items.at(-1).children;
    expect(originals.map((x: any) => x.name)).toEqual(before);
    expect(originals.every((x: any) => x.documentId)).toBe(true);
    expect((await http(null, folderRoute.GET, { id: water.id })).status).toBe(401);
  });

  it('10. blocks people without approval rights, also when they call the API directly', async () => {
    const { users } = await get(water.id);
    await act('coordinator', water.id, { action: 'assign', userId: users.find((u: any) => u.role === 'project_manager').id });
    // The addendum of scenario 5 has to be read first.
    expect((await act('coordinator', water.id, { action: 'request_formal' })).status).toBe(409);
    for (const x of (await get(water.id)).addenda.filter((y: any) => !y.reviewed_at)) await act('coordinator', water.id, { action: 'review_addendum', addendumId: x.id });
    expect((await act('coordinator', water.id, { action: 'request_formal' })).status).toBe(200);
    for (const who of ['coordinator', 'pm', 'reviewer', 'leader', 'admin']) {
      const r = await act(who, water.id, { action: 'formal', decision: 'go', comments: 'ok' });
      expect(r.status, who).toBe(403);
    }
    expect((await http(null, tenders.GET)).status).toBe(401);
    expect((await get(water.id)).tender.stage).toBe('go_no_go');
  });

  it('9. records a formal Go decision with comments, date and person', async () => {
    const r = await act('executive', water.id, { action: 'formal', decision: 'go', comments: 'Strong fit with our water team.' });
    expect(r.status).toBe(200);
    const d = await get(water.id);
    expect(d.tender).toMatchObject({ stage: 'proposal', formal_decision: 'go' });
    expect(d.decisions.at(-1)).toMatchObject({ kind: 'formal', decision: 'go', person: 'Eva Executive' });
    expect(d.tender.folder_path).toMatch(/^Proposals\/Active Proposals\//);
    expect(existsSync(folder(`${d.tender.folder_path}/Approvals/Approval record.txt`))).toBe(true);
    expect(readdirSync(folder('Proposals/Go-No-Go'))).toHaveLength(0);
  });

  it('11. creates the compliance matrix and the proposal handover', async () => {
    const p = (await get(water.id)).packages.find((x: any) => x.kind === 'proposal');
    expect(p.content.complianceMatrix.length).toBeGreaterThanOrEqual(5);
    expect(p.content.complianceMatrix[0].source.quote).toBeTruthy();
    expect(p.content.requiredDocuments.join()).toMatch(/Schedule of Rates/);
    expect(p.content.internalDeadlines).toHaveLength(5);
    await act('coordinator', water.id, { action: 'send_handover', kind: 'proposal' });
    expect((await get(water.id)).packages[0]).toMatchObject({ delivery_status: 'sent', delivery_ref: expect.stringMatching(/^SIM-/) });
  });

  const finish = async (id: string) => {
    for (const r of (await get(id)).requirements.filter((x: any) => x.mandatory)) await act('coordinator', id, { action: 'requirement', requirementId: r.id, status: 'met', reason: 'Checked with the team.', response: 'See section 3.' });
    expect((await act('reviewer', id, { action: 'compliance_review' })).status).toBe(200);
    const d = await get(id);
    return act('coordinator', id, { action: 'submit', submittedAt: new Date().toISOString(), method: 'Council portal', confirmation: 'REC-1', documentIds: [d.documents[0].id] });
  };

  it('12. records a submission only after the final compliance review', async () => {
    expect((await act('reviewer', water.id, { action: 'compliance_review' })).status).toBe(400);
    expect((await finish(water.id)).status).toBe(200);
    const d = await get(water.id);
    expect(d.tender.stage).toBe('awaiting');
    expect(d.submission).toMatchObject({ method: 'Council portal', confirmation: 'REC-1', person: 'Cora Coordinator' });
  });

  it('13. records a win and creates the project handover', async () => {
    await act('coordinator', water.id, { action: 'outcome', outcome: 'won' });
    await act('coordinator', water.id, { action: 'send_handover', kind: 'project' });
    const d = await get(water.id);
    expect(d.tender.folder_path).toMatch(/^Proposals\/Archive\/Won\//);
    expect(d.packages.find((x: any) => x.kind === 'project')).toMatchObject({ delivery_status: 'sent', content: { project: { clientReference: 'RSC-2027-014' } } });
  });

  it('14. records a loss with lessons learned and archives it', async () => {
    const { id } = await tenderBy('CC-T-551');
    const { users } = await get(id);
    await act('leader', id, { action: 'pursuit', decision: 'pursue' });
    await act('coordinator', id, { action: 'create_folder' });
    await act('coordinator', id, { action: 'assign', userId: users[0].id });
    await act('coordinator', id, { action: 'request_formal' });
    await act('executive', id, { action: 'formal', decision: 'go', comments: 'Go.' });
    expect((await finish(id)).status).toBe(200);
    const [i] = await upload(file('09'));
    expect(i).toMatchObject({ category: 'outcome', status: 'done' });
    expect((await get(id)).tender.stage).toBe('awaiting'); // an email never records the result by itself
    expect((await act('coordinator', id, { action: 'outcome', outcome: 'lost' })).status).toBe(400);
    await act('coordinator', id, { action: 'outcome', outcome: 'lost', reasons: 'Our price was too high.', lessons: 'Offer a smaller first stage.' });
    expect((await get(id)).tender).toMatchObject({ stage: 'lost', folder_path: expect.stringMatching(/Archive\/Lost/) });
  });

  it('15. recovers after a failed synchronisation without losing or repeating anything', async () => {
    const { id } = await tenderBy('HPA-88120');
    await act('leader', id, { action: 'pursuit', decision: 'pursue' });
    const outage = (on: boolean) => http('admin', settings.PUT, { method: 'PUT', json: { key: 'general', value: { ...DEFAULTS.general, simulateOutage: on } } });
    await outage(true);
    await act('coordinator', id, { action: 'create_folder' });
    let d = await get(id);
    expect(d.tender.sync_status).toBe('failed');
    expect(d.jobError.last_error).toMatch(/could not be reached/);
    expect(d.documents).toHaveLength(1);
    for (let i = 0; i < 4; i++) await drain();
    expect((await get(id)).jobError.status).toBe('failed');
    await outage(false);
    await act('coordinator', id, { action: 'retry_sync' });
    d = await get(id);
    expect(d.tender.sync_status).toBe('synced');
    expect(readdirSync(folder(`${d.tender.folder_path}/Original Documents`)).filter((x) => !x.startsWith('.'))).toHaveLength(1);
  });

  it('16. answers questions with evidence', async () => {
    const soon = (await ask('executive', 'Which tenders are closing within the next seven days?')).data;
    expect(soon.answer).toMatch(/Flood Study/);
    expect(soon.sources).toHaveLength(1);
    const { id } = await tenderBy('HPA-88120');
    expect((await ask('executive', 'Why has this tender been recommended as No-Go?', id)).data.answer).toMatch(/licence/);
    expect((await ask('executive', 'Show all tenders we lost and the reasons why')).data.answer).toMatch(/price was too high/);
    expect((await ask('executive', 'What has changed since the original?', water.id)).data.sources.some((s: any) => s.documentId)).toBe(true);
  });
});
