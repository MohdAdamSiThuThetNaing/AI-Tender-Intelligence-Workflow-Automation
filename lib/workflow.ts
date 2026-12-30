import { z } from 'zod';
import { audit } from './audit';
import { can, mayDecide, visibility, type User } from './auth';
import { bidCost, record } from './bid';
import { one, ownerRights, q, tx, type Db, type Row } from './db';
import { saveGenerated } from './documents';
import { badRequest, conflict, forbidden, notFound } from './errors';
import { buildProjectPackage, buildProposalPackage } from './handover';
import { enqueue } from './jobs';
import { getSettings, type Permission } from './settings';
import { folderName } from './sync';
import { fmtClosing, validTz, wallClock, zonedToUtc } from './text';

export const STAGES = {
  identified: 'Identified', pursuit: 'Pursuit decision', administration: 'Preparation', go_no_go: 'Go / No-Go', proposal: 'Proposal',
  submission: 'Submission', awaiting: 'Awaiting result', won: 'Won', lost: 'Lost', withdrawn: 'Withdrawn', declined: 'Declined',
} as const;
export type Stage = keyof typeof STAGES;
export const CLOSED: Stage[] = ['won', 'lost', 'withdrawn', 'declined'];

const id = z.uuid(), comment = z.string().trim().max(4000);
const base = { version: z.number().int() };
export const Action = z.discriminatedUnion('action', [
  z.object({ ...base, action: z.literal('pursuit'), decision: z.enum(['pursue', 'decline', 'more_info']), comments: comment.optional() }),
  z.object({ ...base, action: z.literal('confirm'), fields: z.array(z.string()).min(1) }),
  z.object({ ...base, action: z.literal('edit'), fields: z.record(z.string(), z.string().nullable()) }),
  z.object({ ...base, action: z.literal('assign'), userId: id.nullable() }),
  z.object({ ...base, action: z.literal('documents_complete'), value: z.boolean() }),
  z.object({ ...base, action: z.literal('confidential'), value: z.boolean() }),
  z.object({ ...base, action: z.literal('create_folder') }),
  z.object({ ...base, action: z.literal('retry_sync') }),
  z.object({ ...base, action: z.literal('reassess') }),
  z.object({ ...base, action: z.literal('requirement'), requirementId: id, status: z.enum(['met', 'not_met', 'unknown']).optional(), reason: comment.optional(), response: comment.optional(), ownerId: id.nullable().optional() }),
  z.object({ ...base, action: z.literal('resolve_change'), changeId: id, accept: z.boolean() }),
  z.object({ ...base, action: z.literal('review_addendum'), addendumId: id }),
  z.object({ ...base, action: z.literal('replace_requirement'), addendumId: id, requirementId: id, undo: z.boolean().default(false) }),
  z.object({ ...base, action: z.literal('reopen_formal'), comments: comment.min(1, 'Write why the decision must be made again.') }),
  z.object({ ...base, action: z.literal('bid_cost'), hours: z.number().min(0).max(20_000).nullable(), value: z.number().min(0).max(100_000_000_000).nullable() }),
  z.object({ ...base, action: z.literal('request_formal') }),
  z.object({ ...base, action: z.literal('formal'), decision: z.enum(['go', 'no_go', 'hold']), comments: comment.min(1, 'Write a short reason for the decision.') }),
  z.object({ ...base, action: z.literal('compliance_review') }),
  z.object({ ...base, action: z.literal('submit'), submittedAt: z.iso.datetime({ offset: true }), method: comment.min(1, 'Enter how the tender was submitted.'), confirmation: comment.optional(), documentIds: z.array(id).default([]) }),
  z.object({ ...base, action: z.literal('outcome'), outcome: z.enum(['won', 'lost', 'withdrawn']), feedback: comment.optional(), reasons: comment.optional(), lessons: comment.optional() }),
  z.object({ ...base, action: z.literal('send_handover'), kind: z.enum(['proposal', 'project']) }),
]);
export type Action = z.infer<typeof Action>;

/** Who may do it, and in which stage. The server checks this for every request, so the API cannot be used to get around it. */
export const RULES: Record<Action['action'], { needs: Permission; stages: Stage[] | 'open' | 'any' }> = {
  pursuit: { needs: 'pursuit.decide', stages: ['pursuit'] },
  confirm: { needs: 'tender.edit', stages: 'open' }, edit: { needs: 'tender.edit', stages: 'open' }, assign: { needs: 'tender.edit', stages: 'open' },
  documents_complete: { needs: 'tender.edit', stages: 'open' }, confidential: { needs: 'tender.edit', stages: 'any' },
  create_folder: { needs: 'tender.edit', stages: ['administration', 'go_no_go', 'proposal', 'submission', 'awaiting'] }, retry_sync: { needs: 'tender.edit', stages: 'any' },
  reassess: { needs: 'tender.edit', stages: 'open' }, requirement: { needs: 'proposal.edit', stages: 'open' }, resolve_change: { needs: 'tender.edit', stages: 'open' },
  review_addendum: { needs: 'tender.edit', stages: 'open' }, replace_requirement: { needs: 'tender.edit', stages: 'open' }, reopen_formal: { needs: 'tender.edit', stages: ['proposal', 'submission'] }, bid_cost: { needs: 'tender.edit', stages: 'open' },
  request_formal: { needs: 'tender.edit', stages: ['administration'] },
  formal: { needs: 'formal.decide', stages: ['go_no_go'] },
  compliance_review: { needs: 'proposal.edit', stages: ['proposal'] },
  submit: { needs: 'submission.record', stages: ['submission'] },
  outcome: { needs: 'outcome.record', stages: 'open' },
  send_handover: { needs: 'tender.edit', stages: 'any' },
};
export const stageAllows = (a: Action['action'], stage: Stage) => { const s = RULES[a].stages; return s === 'any' || (s === 'open' ? !CLOSED.includes(stage) : s.includes(stage)); };

export const EDITABLE = ['title', 'reference', 'client', 'publication_date', 'location', 'project_type', 'portfolio', 'scope', 'submission_instructions', 'closing', 'timezone'];

export async function loadTender(user: User, tenderId: string, db?: Db, lock = false) {
  if (!id.safeParse(tenderId).success) throw notFound('Tender not found.');
  const v = await visibility(user, 't', 2);
  const t = await one(`select t.* from tenders t where t.id = $1 and ${v.sql}${lock ? ' for update' : ''}`, [tenderId, v.param], db);
  if (!t) throw notFound('Tender not found.');
  return t;
}

/** Applies edited values. Used by the tender page and by the register import. */
export async function editFields(db: Db, t: Row, fields: Record<string, string | null>, origin: string) {
  const s = await getSettings(db);
  const set: Row = {}, changed: string[] = [];
  const log = async (f: string, a: any, b: any) => { changed.push(f); await q('insert into changes (tender_id, field, old_value, new_value, origin) values ($1,$2,$3,$4,$5)', [t.id, f, a, b, origin], db); };
  for (const [f, raw] of Object.entries(fields)) {
    if (!EDITABLE.includes(f)) throw badRequest(`${f} cannot be edited.`);
    const v = raw?.trim() || null;
    if (f === 'closing' || f === 'timezone') continue;
    if (f === 'title' && !v) throw badRequest('The title cannot be empty.');
    if (f === 'publication_date' && v && (!/^\d{4}-\d\d-\d\d$/.test(v) || isNaN(Date.parse(v)))) throw badRequest('Write the publication date as YYYY-MM-DD.');
    if (f === 'portfolio' && v && !s.profile.portfolios.includes(v)) throw badRequest(`Unknown portfolio. Use one of: ${s.profile.portfolios.join(', ')}.`);
    if (v !== t[f]) { set[f] = v; await log(f, t[f], v); }
  }
  if ('closing' in fields || 'timezone' in fields) {
    const tz = fields.timezone || t.timezone || s.general.defaultTimezone;
    if (!validTz(tz)) throw badRequest('Unknown timezone. Use a name such as Australia/Brisbane.');
    if ('closing' in fields) {
      const c = fields.closing?.trim();
      if (c && !/^\d{4}-\d\d-\d\d([T ]\d\d:\d\d)?$/.test(c)) throw badRequest('Write the closing date as YYYY-MM-DD HH:MM.');
      const at = c ? zonedToUtc(c, tz) : null;
      if (+(at ?? 0) !== +(t.closing_at ?? 0)) await log('closing', t.closing_at?.toISOString() ?? null, at?.toISOString() ?? null);
      Object.assign(set, { closing_at: at, closing_has_time: !!c && c.length > 10 });
    }
    else if (t.closing_at && tz !== t.timezone) {
      // Only the timezone changed: the time on the clock stays the same.
      set.closing_at = zonedToUtc(wallClock(new Date(t.closing_at), t.timezone ?? 'UTC'), tz);
      await log('closing', t.closing_at.toISOString(), set.closing_at.toISOString());
    }
    Object.assign(set, { timezone: tz, timezone_assumed: fields.timezone ? false : t.timezone_assumed });
  }
  const cols = Object.keys(set);
  if (cols.length) await q(`update tenders set ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} where id = $1`, [t.id, ...cols.map((c) => set[c])], db);
  return changed;
}

const move = (db: Db, t: Row, stage: Stage, extra: Row = {}) => {
  const set = { stage, ...extra }, k = Object.keys(set);
  return q(`update tenders set ${k.map((c, i) => `${c} = $${i + 2}`).join(', ')} where id = $1`, [t.id, ...Object.values(set)], db);
};

/** The text of the rule that takes the place of an older requirement: a requirement of the addendum, or the change it names. */
export const newRule = (addendum: Row, k: { because: string }): string => {
  const change = addendum.added.some((r: any) => r.text === k.because) ? null : addendum.items.find((i: any) => i.list === 'amendment' && i.after === k.because);
  return change ? change.text : k.because;
};

/** A mandatory requirement without an answer opens a finished compliance review again. The proposal package gets the new list. */
async function requirementsChanged(db: Db, t: Row) {
  if (t.stage === 'submission' && (await one(`select 1 from requirements where tender_id = $1 and replaced_at is null and mandatory and (status <> 'met' or coalesce(response, '') = '')`, [t.id], db))) await move(db, t, 'proposal', { compliance_reviewed_by: null, compliance_reviewed_at: null });
  if (['proposal', 'submission'].includes(t.stage)) await q(`update packages set content = $2, delivery_status = 'not_sent', delivery_ref = null where tender_id = $1 and kind = 'proposal' and delivery_status <> 'pending'`, [t.id, JSON.stringify(await buildProposalPackage(db, t))], db);
}

export async function act(user: User, tenderId: string, a: Action) {
  return tx(async (db) => {
    const t = await loadTender(user, tenderId, db, true);
    const rule = RULES[a.action];
    if (!(await can(user, rule.needs, db))) throw forbidden();
    if (a.version !== t.version) throw conflict('Someone else changed this tender. The page now shows the latest version. Check it and try again.');
    if (!stageAllows(a.action, t.stage)) throw conflict(`This is not possible while the tender is in the stage "${STAGES[t.stage as Stage]}".`);

    if (a.action === 'assign' || a.action === 'confidential') await ownerRights(db); // the person may lose sight of the tender

    const reqs = await q('select * from requirements where tender_id = $1 and replaced_at is null order by created_at', [t.id], db);
    const latest = await one('select * from assessments where tender_id = $1 order by created_at desc limit 1', [t.id], db);
    let detail: Row = {}, name: string = a.action;
    const right = a.action === 'pursuit' || a.action === 'formal' ? await mayDecide(user, a.action, t, db) : null;
    if ((a.action === 'pursuit' || a.action === 'formal') && !right) throw forbidden(a.action === 'pursuit' && t.portfolio ? `Only the Portfolio Leader for ${t.portfolio} can decide this tender.` : undefined);
    const instead = right?.instead ?? null; // the person this user stands in for
    const decide = (kind: string, decision: string, comments?: string) =>
      q('insert into decisions (tender_id, kind, decision, comments, user_id, assessment_id, for_user_id) values ($1,$2,$3,$4,$5,$6,$7)', [t.id, kind, decision, comments || null, user.id, latest?.id ?? null, instead?.user_id ?? null], db);
    const unread = await one('select 1 from addenda where tender_id = $1 and reviewed_at is null', [t.id], db);
    if (unread && (['request_formal', 'compliance_review', 'submit'].includes(a.action) || (a.action === 'formal' && a.decision === 'go'))) throw conflict('An addendum has not been read yet. Read what it changed first.');
    const sync = () => enqueue(db, 'sync', t.id);

    switch (a.action) {
      case 'pursuit': {
        if (a.decision !== 'pursue' && !a.comments) throw badRequest(a.decision === 'decline' ? 'Write why you decline this tender.' : 'Write which information you need.');
        await decide('pursuit', a.decision, a.comments);
        await move(db, t, a.decision === 'pursue' ? 'administration' : a.decision === 'decline' ? 'declined' : 'pursuit', { pursuit_decision: a.decision });
        name = 'Pursuit decision'; detail = { decision: a.decision, comments: a.comments, insteadOf: instead?.name };
        break;
      }
      case 'confirm': {
        await q('update tenders set confirmed_fields = array(select distinct unnest(confirmed_fields || $2::text[])) where id = $1', [t.id, a.fields.filter((f) => EDITABLE.includes(f))], db);
        name = 'Details confirmed'; detail = { fields: a.fields };
        break;
      }
      case 'edit': {
        const changed = await editFields(db, t, a.fields, 'person');
        await q('update tenders set confirmed_fields = array(select distinct unnest(confirmed_fields || $2::text[])) where id = $1', [t.id, changed], db);
        if (changed.length) await enqueue(db, 'assess', t.id);
        name = 'Details edited'; detail = { fields: changed };
        break;
      }
      case 'assign': {
        const u = a.userId ? await one('select name from users where id = $1 and active', [a.userId], db) : null;
        if (a.userId && !u) throw badRequest('This person does not exist.');
        await q('update tenders set responsible_id = $2 where id = $1', [t.id, a.userId], db);
        name = 'Responsible person changed'; detail = { to: u?.name ?? 'Nobody' };
        break;
      }
      case 'documents_complete': await q('update tenders set documents_complete = $2 where id = $1', [t.id, a.value], db); name = a.value ? 'Documents marked complete' : 'Documents marked incomplete'; break;
      case 'confidential': await q('update tenders set confidential = $2 where id = $1', [t.id, a.value], db); name = a.value ? 'Marked confidential' : 'Confidential mark removed'; break;
      case 'create_folder': {
        // The name is fixed the first time. Repeating this action, or renaming the tender, never makes a second folder.
        if (!t.folder_name) await q('update tenders set folder_name = $2 where id = $1', [t.id, folderName(t, await getSettings(db))], db);
        await sync(); name = 'Folder requested';
        break;
      }
      case 'retry_sync': if (!t.folder_name) throw badRequest('This tender has no folder yet.'); await sync(); name = 'Folder sync retried'; break;
      case 'reassess': await enqueue(db, 'assess', t.id); name = 'New assessment requested'; break;
      case 'requirement': {
        const r = reqs.find((x) => x.id === a.requirementId);
        if (!r) throw notFound('Requirement not found.');
        if (a.status && a.status !== r.status) {
          if (!a.reason) throw badRequest('Write why you change this. The reason is kept in the history.');
          await q('update requirements set status = $2, rationale = $3, decided_by = $4 where id = $1', [r.id, a.status, a.reason, user.id], db);
          await enqueue(db, 'assess', t.id);
        }
        if (a.response !== undefined) await q('update requirements set response = $2 where id = $1', [r.id, a.response || null], db);
        if (a.ownerId !== undefined) await q('update requirements set owner_id = $2 where id = $1', [r.id, a.ownerId], db);
        name = 'Requirement updated'; detail = { requirement: r.text, from: r.status, to: a.status, reason: a.reason, response: a.response };
        break;
      }
      case 'resolve_change': {
        const c = await one(`select * from changes where id = $1 and tender_id = $2 and status = 'conflict'`, [a.changeId, t.id], db);
        if (!c) throw notFound('This conflict was already resolved.');
        if (a.accept) {
          if (c.field === 'closing') await q(`update tenders set closing_at = $2, closing_has_time = to_char($2::timestamptz at time zone coalesce(timezone, 'UTC'), 'HH24:MI') <> '23:59' where id = $1`, [t.id, c.new_value], db);
          else await editFields(db, t, { [c.field]: c.new_value }, 'person');
          await enqueue(db, 'assess', t.id);
        }
        await q('update changes set status = $2 where id = $1', [c.id, a.accept ? 'applied' : 'rejected'], db);
        name = 'Conflict resolved'; detail = { field: c.field, kept: a.accept ? c.new_value : c.old_value, dropped: a.accept ? c.old_value : c.new_value };
        break;
      }
      case 'review_addendum': {
        const x = await one('update addenda set reviewed_by = $3, reviewed_at = now() where id = $1 and tender_id = $2 and reviewed_at is null returning *', [a.addendumId, t.id, user.id], db);
        if (!x) throw notFound('This addendum was already read.');
        await requirementsChanged(db, t);
        name = 'Addendum read'; detail = { file: x.filename };
        break;
      }
      case 'replace_requirement': {
        const x = await one('select * from addenda where id = $1 and tender_id = $2', [a.addendumId, t.id], db), k = x?.recheck.find((r: any) => r.id === a.requirementId);
        const old = k && (await one('select * from requirements where id = $1 and tender_id = $2', [k.id, t.id], db));
        if (!x || !old) throw badRequest('This addendum does not name this requirement as changed.');
        if (!a.undo) {
          if (old.replaced_at) throw conflict('This requirement was already replaced.');
          await q('update requirements set replaced_at = now(), replaced_by = $2, replaced_addendum = $3 where id = $1', [old.id, user.id, x.id], db);
          // The new rule must be in the list before the old one leaves it. Usually the addendum already added it; if it only named the change, it is added here.
          const text = newRule(x, k);
          let next = await one('select id from requirements where tender_id = $1 and text = $2 and replaced_at is null', [t.id, text], db);
          const quote = x.items.find((i: any) => i.list === 'amendment' && i.after === k.because)?.quote ?? null;
          if (!next) next = await one(`insert into requirements (tender_id, text, category, mandatory, document_id, quote, replaces)
            values ($1, $2, $3, $4, (select id from documents where tender_id = $1 and filename = $5 order by created_at desc limit 1), $6, $7) returning id`, [t.id, text, old.category, old.mandatory, x.filename, quote, old.id], db);
          // What was mandatory stays mandatory, and keeps its owner. The old response is not copied, because it answers the old rule.
          await q('update requirements set mandatory = mandatory or $2, owner_id = coalesce(owner_id, $3) where id = $1', [next!.id, old.mandatory, old.owner_id], db);
          name = 'Requirement replaced'; detail = { requirement: old.text, now: text, file: x.filename };
        } else {
          if (!old.replaced_at || old.replaced_addendum !== x.id) throw conflict('This requirement is already in the list.');
          await q('update requirements set replaced_at = null, replaced_by = null, replaced_addendum = null where id = $1', [old.id], db);
          // Takes back what the replacement added, unless somebody has worked on it or another replaced requirement needs it.
          const rest = x.recheck.filter((r: any) => r.because === k.because && r.id !== old.id).map((r: any) => r.id);
          if (!(await one('select 1 from requirements where id = any($1::uuid[]) and replaced_at is not null', [rest], db))) await q(`delete from requirements where replaces = any($1::uuid[]) and decided_by is null and response is null and replaced_at is null`, [[old.id, ...rest]], db);
          name = 'Requirement brought back'; detail = { requirement: old.text, file: x.filename };
        }
        await requirementsChanged(db, t);
        await enqueue(db, 'assess', t.id);
        break;
      }
      case 'reopen_formal': {
        await move(db, t, 'go_no_go', { formal_decision: null, compliance_reviewed_by: null, compliance_reviewed_at: null });
        await sync(); name = 'Sent back to Go / No-Go'; detail = { comments: a.comments };
        break;
      }
      case 'bid_cost': {
        await q('update tenders set bid_hours = $2, bid_value = $3 where id = $1', [t.id, a.hours, a.value], db);
        name = 'Cost to bid changed'; detail = { hours: a.hours, contractValue: a.value };
        break;
      }
      case 'request_formal': {
        const todo = [!t.closing_at && 'add the closing date', !t.responsible_id && 'choose a responsible person', !t.folder_name && 'create the folder', !latest && 'wait for the assessment'].filter(Boolean);
        if (todo.length) throw badRequest(`Before the Go / No-Go review: ${todo.join(', ')}.`);
        if (await one(`select 1 from changes where tender_id = $1 and status = 'conflict'`, [t.id], db)) throw badRequest('Resolve the conflicting information first.');
        await saveGenerated(db, t.id, 'Assessment.txt', 'assessment', assessmentText(t, latest!), user.id);
        await move(db, t, 'go_no_go'); await sync();
        name = 'Sent to Go / No-Go review';
        break;
      }
      case 'formal': {
        const failed = reqs.filter((r) => r.mandatory && r.status === 'not_met');
        if (a.decision === 'go' && failed.length) throw conflict(`Go is not possible because a mandatory requirement is not met: ${failed.map((r) => r.text.replace(/\.$/, '')).join('; ')}. If this has changed, update the requirement first.`);
        if (a.decision === 'go' && t.closing_at && new Date(t.closing_at) < new Date()) throw conflict('Go is not possible because the closing date has passed.');
        await decide('formal', a.decision, a.comments);
        await move(db, t, a.decision === 'go' ? 'proposal' : a.decision === 'no_go' ? 'declined' : 'go_no_go', { formal_decision: a.decision });
        await saveGenerated(db, t.id, 'Approval record.txt', 'approval', [`Formal decision: ${{ go: 'Go', no_go: 'No-Go', hold: 'Hold' }[a.decision]}`, `Tender: ${t.code} ${t.title}`, `Decided by: ${user.name} (${user.email})${instead ? `, standing in for ${instead.name}` : ''}`, `Cost to bid at that time: ${costLine(t, await getSettings(db), await record())}`, `Date: ${new Date().toISOString()}`, `AI recommendation at that time: ${latest?.recommendation} (score ${latest?.score ?? 'none'}, ${latest?.provider})`, `Comments: ${a.comments}`].join('\n'), user.id);
        if (a.decision === 'go') {
          const p = await buildProposalPackage(db, t);
          await q(`insert into packages (tender_id, kind, content) values ($1,'proposal',$2) on conflict (tender_id, kind) do update set content = excluded.content`, [t.id, JSON.stringify(p)], db);
          await saveGenerated(db, t.id, 'Proposal handover.json', 'compliance', JSON.stringify(p, null, 2), user.id);
        }
        await sync(); name = 'Formal decision'; detail = { decision: a.decision, comments: a.comments, insteadOf: instead?.name };
        break;
      }
      case 'compliance_review': {
        const open = reqs.filter((r) => r.mandatory && (r.status !== 'met' || !r.response));
        if (open.length) throw badRequest(`${open.length} mandatory requirement${open.length > 1 ? 's are' : ' is'} not finished. Each one needs the status "Met" and a response.`);
        await move(db, t, 'submission', { compliance_reviewed_by: user.id, compliance_reviewed_at: new Date() });
        name = 'Final compliance review completed';
        break;
      }
      case 'submit': {
        if (new Date(a.submittedAt).getTime() > Date.now() + 5 * 60_000) throw badRequest('The submission time cannot be in the future.');
        const n = (await one('select count(*)::int as n from documents where tender_id = $1 and id = any($2)', [t.id, a.documentIds], db))!.n;
        if (n !== new Set(a.documentIds).size) throw badRequest('A chosen document does not belong to this tender.');
        await q('insert into submissions (tender_id, submitted_at, method, confirmation, document_ids, user_id) values ($1,$2,$3,$4,$5,$6)', [t.id, a.submittedAt, a.method, a.confirmation || null, a.documentIds, user.id], db);
        await move(db, t, 'awaiting');
        const late = t.closing_at && new Date(a.submittedAt) > new Date(t.closing_at);
        await saveGenerated(db, t.id, 'Submission record.txt', 'submission', [`Submitted: ${a.submittedAt}${late ? ' (after the closing time)' : ''}`, `Method: ${a.method}`, `Confirmation: ${a.confirmation || 'none'}`, `Documents: ${a.documentIds.length ? (await q('select filename from documents where id = any($1) order by filename', [a.documentIds], db)).map((x) => x.filename).join(', ') : 'not recorded'}`, `Recorded by: ${user.name}`].join('\n'), user.id);
        await sync(); name = 'Submission recorded'; detail = { submittedAt: a.submittedAt, method: a.method, late: !!late };
        break;
      }
      case 'outcome': {
        if (a.outcome !== 'withdrawn' && t.stage !== 'awaiting') throw conflict('Won or Lost can be recorded only after the submission.');
        if (a.outcome === 'lost' && (!a.reasons || !a.lessons)) throw badRequest('Write the reasons and the lessons learned.');
        if (a.outcome === 'withdrawn' && !a.reasons) throw badRequest('Write why the tender is withdrawn.');
        await q('insert into outcomes (tender_id, outcome, feedback, reasons, lessons, user_id) values ($1,$2,$3,$4,$5,$6)', [t.id, a.outcome, a.feedback || null, a.reasons || null, a.lessons || null, user.id], db);
        await move(db, t, a.outcome);
        if (a.outcome === 'won') {
          const p = await buildProjectPackage(db, t);
          await q(`insert into packages (tender_id, kind, content) values ($1,'project',$2)`, [t.id, JSON.stringify(p)], db);
          await saveGenerated(db, t.id, 'Project handover.json', 'handover', JSON.stringify(p, null, 2), user.id);
        }
        if (t.folder_name) await sync();
        name = 'Outcome recorded'; detail = { outcome: a.outcome, reasons: a.reasons };
        break;
      }
      case 'send_handover': {
        const p = await one(`update packages set delivery_status = 'pending' where tender_id = $1 and kind = $2 and delivery_status <> 'sent' returning id`, [t.id, a.kind], db);
        if (!p) throw badRequest('There is no unsent handover package.');
        await enqueue(db, 'handover', p.id); name = 'Handover queued'; detail = { kind: a.kind };
        break;
      }
    }
    await q('update tenders set version = version + 1, updated_at = now() where id = $1', [t.id], db);
    await audit(db, user, name, { tenderId: t.id, detail });
    return { ok: true };
  });
}

function costLine(t: Row, s: Awaited<ReturnType<typeof getSettings>>, r: { won: number; lost: number }) {
  const b = bidCost(t, s, r.won, r.lost);
  return b.hours === null ? 'not estimated' : `${b.hours} hours${b.cost === null ? '' : `, ${b.currency} ${b.cost}`}`;
}
function assessmentText(t: Row, a: Row) {
  return [`Assessment of ${t.code} ${t.title}`, `Client: ${t.client ?? 'not stated'}`, `Closing: ${fmtClosing(t as any)}`, `Made by: ${a.provider}, ${new Date(a.created_at).toISOString()}`, '',
    `Recommendation: ${a.recommendation} (score ${a.score ?? 'none'}). This is advice. A person makes the decision.`, a.explanation, '', 'Criteria:', ...a.criteria.map((c: any) => `- ${c.label}: ${c.score ?? 'not judged'} (weight ${c.weight}). ${c.reason}`),
    '', 'Risks:', ...a.risks.map((x: string) => `- ${x}`), 'Gaps:', ...a.gaps.map((x: string) => `- ${x}`), 'Missing information:', ...a.missing.map((x: string) => `- ${x}`)].join('\n');
}
