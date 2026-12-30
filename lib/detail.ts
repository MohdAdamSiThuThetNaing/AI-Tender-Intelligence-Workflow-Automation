import { isPaused, pausedJobs } from './agents/run';
import { can, mayDecide, visibility, type User } from './auth';
import { bidCost, record } from './bid';
import { withChanges } from './changed';
import { getSettings } from './settings';
import { q, one } from './db';
import { usualTime } from './progress';
import { PERMISSIONS, type Permission } from './settings';
import { loadTender, newRule } from './workflow';

export async function tenderDetail(user: User, id: string) {
  const t = await loadTender(user, id);
  const p = [t.id], paused = await pausedJobs();
  const [documents, allRequirements, assessments, decisions, changes, packages, audit, users, submission, outcome, pending, failedJob] = await Promise.all([
    q('select d.id, filename, kind, version, size, parse_status, parse_error, sp_path, sp_status, d.created_at from documents d where tender_id = $1 order by d.created_at, version', p),
    q('select r.*, u.name as owner, d.filename, b.name as decided_by_name, x.name as replaced_by_name from requirements r left join users x on x.id = r.replaced_by left join users u on u.id = r.owner_id left join documents d on d.id = r.document_id left join users b on b.id = r.decided_by where r.tender_id = $1 order by mandatory desc, r.created_at', p),
    q('select * from assessments where tender_id = $1 order by created_at desc limit 1', p),
    q('select d.*, u.name as person, f.name as instead_of from decisions d join users u on u.id = d.user_id left join users f on f.id = d.for_user_id where tender_id = $1 order by created_at', p),
    q('select c.*, d.filename from changes c left join documents d on d.id = c.document_id where c.tender_id = $1 order by c.created_at desc', p),
    q('select * from packages where tender_id = $1', p),
    q('select id, at, actor, action, detail from audit_log where tender_id = $1 order by id desc limit 200', p),
    q('select id, name, role from users where active or id = (select responsible_id from tenders where id = $1) or id in (select owner_id from requirements where tender_id = $1) order by name', p),
    one('select s.*, u.name as person from submissions s join users u on u.id = s.user_id where tender_id = $1', p),
    one('select o.*, u.name as person from outcomes o join users u on u.id = o.user_id where tender_id = $1', p),
    one(`select count(*)::int as n from jobs where status in ('queued','running') and type <> all($2::text[]) and attempts < 2 and (payload->>'id' = $1::text or payload->>'id' in (select id::text from intakes where target_tender_id = $1::uuid))`, [t.id, paused]),
    one(`select last_error, status from jobs where payload->>'id' = $1::text and last_error is not null and status in ('queued','failed') order by id desc limit 1`, p),
  ]);
  const requirements = allRequirements.filter((r) => !r.replaced_at), replaced = allRequirements.filter((r) => r.replaced_at);
  const addenda = await q('select a.*, u.name as reader from addenda a left join users u on u.id = a.reviewed_by where tender_id = $1 order by a.created_at desc', p);
  t.lists = withChanges(t.lists, addenda);
  // What the person will get in place of each old requirement, so nothing is replaced unseen.
  for (const x of addenda) for (const k of x.recheck) k.next = newRule(x, k);
  // Files that were added here but name another tender. The other tender is shown only to a person who may see it.
  const v = await visibility(user, 't', 1);
  const held = (await can(user, 'tender.create')) ? (await q(`select id, filename, result from intakes where target_tender_id = $1 and status = 'needs_review' and result @> '[{"wrong":true}]' order by created_at`, p)).map((i) => ({ id: i.id, filename: i.filename, ...i.result.find((x: any) => x.wrong) })) : [];
  const others = held.length ? await q(`select t.id, t.code, t.title from tenders t where ${v.sql} and t.id = any($2)`, [v.param, held.map((h) => h.otherId).filter(Boolean)]) : [];
  for (const h of held) { h.other = others.find((o) => o.id === h.otherId) ?? null; delete h.otherId; }
  const r = await record(), bid = bidCost(t, await getSettings(), r.won, r.lost);
  const [pursuit, formal] = [await mayDecide(user, 'pursuit', t), await mayDecide(user, 'formal', t)];
  const decide = { pursuit: pursuit && { instead: pursuit.instead?.name ?? null }, formal: formal && { instead: formal.instead?.name ?? null } };
  const permissions = Object.fromEntries(await Promise.all(Object.keys(PERMISSIONS).map(async (k) => [k, await can(user, k as Permission)]))) as Record<Permission, boolean>;
  return { tender: t, documents, requirements, replaced, assessment: assessments[0] ?? null, decisions, changes, packages, audit, users, submission: submission ?? null, outcome: outcome ?? null, busy: pending!.n > 0, jobError: failedJob ?? null, held, seconds: Math.max(0, Math.round((Date.now() - +t.stage_since) / 1000)), usual: t.stage === 'identified' ? await usualTime('analyst') : null, addenda, bid, decide, analystPaused: await isPaused('analyst'), permissions };
}
