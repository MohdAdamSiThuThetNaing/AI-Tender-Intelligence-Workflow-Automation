import { currentLists, listText } from './changed';
import { audit } from './audit';
import { one, q, type Db, type Row } from './db';
import { zonedToUtc } from './text';

const iso = (d: any) => (d ? new Date(d).toISOString() : null);
const DAY = 86_400_000;

/** Splits the time that is left into internal deadlines. */
export function internalDeadlines(closing: Date | null, tz = 'UTC', now = new Date()) {
  if (!closing) return [];
  const total = +closing - +now;
  if (total <= 0) return [];
  return [['Kick-off and responsibilities agreed', 0.1], ['First draft ready', 0.5], ['Internal review finished', 0.75], ['Final compliance review', 0.88], ['Ready to submit', 0.95]]
    .map(([task, part]) => {
      const raw = new Date(+now + total * (part as number));
      // With enough time, a deadline is 5 pm on that day in the tender's timezone, and always before the closing time.
      const end = zonedToUtc(`${new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(raw)}T17:00`, tz);
      return { task: task as string, due: (total > 7 * DAY && end < closing ? end : raw).toISOString() };
    });
}

/** Everything a separate proposal application needs. The format is described in docs/API.md. */
export async function buildProposalPackage(db: Db, t: Row) {
  const lists = await currentLists(t, db);
  const reqs = await q('select r.*, u.name as owner from requirements r left join users u on u.id = r.owner_id where tender_id = $1 and replaced_at is null order by mandatory desc, r.created_at', [t.id], db);
  const docs = await q('select id, filename, kind, version, sha256 from documents where tender_id = $1 order by created_at', [t.id], db);
  const who = await one('select name, email from users where id = $1', [t.responsible_id], db);
  const deadlines = internalDeadlines(t.closing_at && new Date(t.closing_at), t.timezone ?? 'UTC');
  const required = reqs.filter((r) => r.category === 'document' || /\b(provide|submit|include|attach|form|schedule|certificate|statement)\b/i.test(r.text)).map((r) => r.text);
  return {
    schema: 'tender-desk/proposal-handover', schemaVersion: 1, generatedAt: new Date().toISOString(),
    tender: { id: t.id, code: t.code, title: t.title, reference: t.reference, client: t.client, closing: iso(t.closing_at), closingTimeStated: t.closing_has_time, timezone: t.timezone, location: t.location, portfolio: t.portfolio, scope: t.scope, folder: t.folder_path },
    deliverables: (lists.deliverables ?? []).map(listText), evaluationCriteria: (lists.evaluation ?? []).map(listText), risks: (lists.risks ?? []).map(listText),
    complianceMatrix: reqs.map((r, i) => ({ no: i + 1, requirementId: r.id, requirement: r.text, mandatory: r.mandatory, category: r.category, status: r.status, source: r.quote ? { documentId: r.document_id, page: r.page, quote: r.quote } : null })),
    requiredDocuments: required, submission: { instructions: t.submission_instructions },
    responsibilities: [{ role: 'Tender lead', person: who?.name ?? null, email: who?.email ?? null }],
    internalDeadlines: deadlines,
    checklist: ['Confirm the team and responsibilities', 'Read all addenda', ...required.map((r) => `Prepare: ${r}`), 'Answer every line of the compliance matrix', 'Finish the pricing', 'Complete the internal review', 'Complete the final compliance review', 'Submit and save the confirmation'],
    documents: docs,
  };
}

export async function buildProjectPackage(db: Db, t: Row) {
  const lists = await currentLists(t, db);
  const sub = await one('select * from submissions where tender_id = $1', [t.id], db);
  const who = await one('select name, email from users where id = $1', [t.responsible_id], db);
  return {
    schema: 'tender-desk/project-handover', schemaVersion: 1, generatedAt: new Date().toISOString(),
    project: { sourceTenderId: t.id, code: t.code, name: t.title, client: t.client, clientReference: t.reference, location: t.location, portfolio: t.portfolio, scope: t.scope },
    contact: { name: who?.name ?? null, email: who?.email ?? null },
    deliverables: (lists.deliverables ?? []).map(listText), risks: (lists.risks ?? []).map(listText),
    commitments: (await q('select text, response from requirements where tender_id = $1 and mandatory and replaced_at is null order by created_at', [t.id], db)).map((r) => ({ requirement: r.text, ourResponse: r.response })),
    submission: sub && { submittedAt: iso(sub.submitted_at), method: sub.method, confirmation: sub.confirmation }, folder: t.folder_path,
  };
}

/** What a receiving system must offer. WorkflowMax or Proposal Genie get their own adapter with this shape. */
export interface HandoverAdapter { name: string; simulated: boolean; send(key: string, body: any): Promise<{ ref: string }> }

/** Checks the package as a real receiver would, then returns a reference that is clearly marked as simulated. */
const simulatedReceiver = (name: string): HandoverAdapter => ({
  name, simulated: true,
  async send(key, body) {
    if (!body?.schema || body.schemaVersion !== 1) throw new Error(`${name} rejected the package: unknown format.`);
    return { ref: `SIM-${key.slice(0, 8).toUpperCase()}` };
  },
});
export const ADAPTERS = { proposal: simulatedReceiver('Proposal application (simulated)'), project: simulatedReceiver('WorkflowMax (simulated)') };

export async function deliverPackage(id: string) {
  const p = await one('select * from packages where id = $1', [id]);
  if (!p || p.delivery_status === 'sent') return;
  const a = ADAPTERS[p.kind as 'proposal' | 'project'];
  const { ref } = await a.send(p.id, p.content); // the package id is the idempotency key
  await q(`update packages set delivery_status = 'sent', delivery_ref = $2 where id = $1`, [id, ref]);
  await audit(undefined, null, 'Handover delivered', { tenderId: p.tender_id, detail: { to: a.name, ref } });
}
