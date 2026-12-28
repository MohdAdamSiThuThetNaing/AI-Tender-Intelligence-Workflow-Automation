import { can, visibility, type User } from '../auth';
import { one, q, type Row } from '../db';
import { agentAi } from '../agents/run';
import { getSettings } from '../settings';
import { mail } from './index';

const scope = () => { const p = mail().provider; return [p?.id ?? '', p?.mailbox ?? '']; };
/** An email about a tender that this user may not see is left out completely. */
const SELECT = (v: string) => `select m.id, m.subject, m.sender_name, m.sender_email, m.preview, m.received_at, m.created_at, m.opened_at, m.problem, m.intake_id,
    i.status, i.category, i.reason, i.provider as read_by, i.error, i.result, i.updated_at as read_at,
    (select coalesce(json_agg(json_build_object('id', t.id, 'code', t.code, 'title', t.title, 'client', t.client, 'stage', t.stage, 'closing_at', t.closing_at, 'closing_has_time', t.closing_has_time, 'timezone', t.timezone,
        'score', a.score, 'recommendation', a.recommendation, 'explanation', a.explanation, 'assessed_at', a.created_at, 'assessed_by', a.provider,
        'assessing', exists (select 1 from jobs j where j.type = 'assess' and j.payload->>'id' = t.id::text and j.status in ('queued','running')),
        'failed', a.id is null and exists (select 1 from jobs j where j.type = 'assess' and j.payload->>'id' = t.id::text and j.status = 'failed'), 'outcome', r->>'outcome', 'note', r->>'note') order by n), '[]')
      from jsonb_array_elements(i.result) with ordinality x(r, n) join tenders t on t.id = (r->>'tenderId')::uuid
      left join lateral (select * from assessments where tender_id = t.id order by created_at desc limit 1) a on true) as tenders
  from mails m left join intakes i on i.id = m.intake_id
  where m.provider = $2 and m.mailbox = $3 and not exists (select 1 from jsonb_array_elements(coalesce(i.result, '[]')) r join tenders t on t.id = (r->>'tenderId')::uuid where (${v}) is not true)`;

export async function inbox(user: User) {
  const v = await visibility(user), { provider: p, missing } = mail();
  const s = await getSettings();
  const state = p && (await one('select last_ok_at, last_error, started_at from mailboxes where provider = $1 and mailbox = $2', [p.id, p.mailbox]));
  const mails = await q(`${SELECT(v.sql)} order by m.received_at desc, m.created_at desc limit 200`, [v.param, ...scope()]);
  return { box: { name: p?.name ?? 'Microsoft 365', address: p?.mailbox ?? null, simulated: !!p?.simulated, missing, lastOk: state?.last_ok_at ?? null, error: state?.last_error ?? null, since: state?.started_at ?? null, readBy: agentAi('watcher', s).name, paused: !s.agents.watcher.enabled }, mails };
}
export async function oneMail(user: User, id: string): Promise<Row | undefined> {
  const v = await visibility(user);
  return one(`${SELECT(v.sql)} and m.id = $4`, [v.param, ...scope(), id]);
}
/** For the menu: how many emails nobody has opened, and the newest finished one. */
export async function summary(user: User) {
  if (!(await can(user, 'tender.create'))) return { unread: 0, latest: null };
  const v = await visibility(user);
  const rows = await q(`${SELECT(v.sql)} and m.opened_at is null order by m.created_at desc limit 100`, [v.param, ...scope()]);
  const done = rows.find((m) => m.status === 'needs_review' || (m.status === 'done' && m.tenders.length && !m.tenders.some((t: Row) => t.assessing)));
  return { unread: rows.length, latest: done ? { id: done.id, at: done.created_at, subject: done.tenders[0]?.title ?? done.subject, advice: done.tenders.length === 1 ? done.tenders[0].recommendation : null, count: done.tenders.length, review: done.status === 'needs_review' } : null };
}
