import { visibility, type User } from './auth';
import { q, type Row } from './db';
import { bidCost, record } from './bid';
import { listTenders } from './register';
import { getSettings } from './settings';
import { daysLeft } from './text';
import { CLOSED, type Stage } from './workflow';

/** Numbers for the overview page. Everything comes from the register, and only from tenders this user may see. */
export async function overview(user: User) {
  const all = await listTenders(user), v = await visibility(user);
  const open = all.filter((t) => !CLOSED.includes(t.stage)).map((t) => ({ ...t, days: daysLeft(t.closing_at) }) as Row);
  const count = (s: Stage) => all.filter((t) => t.stage === s).length;
  const active = open.filter((t) => t.stage !== 'awaiting');
  const decisions = await q(`select d.id, d.kind, d.decision, d.comments, d.created_at, u.name as person, f.name as instead_of, t.id as tender_id, t.title, a.recommendation, a.score
    from decisions d join tenders t on t.id = d.tender_id join users u on u.id = d.user_id left join users f on f.id = d.for_user_id left join assessments a on a.id = d.assessment_id
    where ${v.sql} order by d.created_at desc limit 6`, [v.param]);
  const s = await getSettings(), r = await record(), costs = active.map((t) => bidCost(t, s, r.won, r.lost));
  return {
    open, count, decisions, bids: { hours: costs.reduce((n, c) => n + (c.hours ?? 0), 0), cost: s.bidding.hourlyRate ? costs.reduce((n, c) => n + (c.cost ?? 0), 0) : null, currency: s.bidding.currency, estimated: costs.filter((c) => c.hours !== null).length, all: costs.length },
    ahead: active.filter((t) => t.days !== null && t.days >= 0).sort((a, b) => a.days - b.days),
    passed: active.filter((t) => t.days !== null && t.days < 0).length,
    undated: active.filter((t) => t.days === null).length,
    waiting: count('pursuit') + count('go_no_go'),
  };
}
