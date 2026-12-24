import { can, type User } from './auth';
import { q, type Row } from './db';
import { listTenders } from './register';
import { daysLeft } from './text';
import { CLOSED, type Stage } from './workflow';

/** One short line for each open tender: what has to happen next, and whether this user can do it. */
export async function todayList(user: User) {
  const [pursue, edit, formal, prop, sub, out] = await Promise.all((['pursuit.decide', 'tender.edit', 'formal.decide', 'proposal.edit', 'submission.record', 'outcome.record'] as const).map((p) => can(user, p)));
  const conflicts = new Set((await q(`select distinct tender_id from changes where status = 'conflict'`)).map((r) => r.tender_id));
  const open = (await listTenders(user)).filter((t) => !CLOSED.includes(t.stage));
  const next = (t: Row): [string, boolean] => {
    if (t.sync_status === 'failed') return ['The folder could not be synchronised', edit];
    if (conflicts.has(t.id)) return ['Two sources disagree. Choose the right value', edit];
    switch (t.stage as Stage) {
      case 'identified': return ['The first assessment is running', false];
      case 'pursuit': return t.pursuit_decision === 'more_info' ? ['More information was requested', edit || pursue] : ['Decide: pursue or decline', pursue && (user.role !== 'portfolio_leader' || !user.portfolio || !t.portfolio || user.portfolio === t.portfolio)];
      case 'administration': return ['Prepare for the Go / No-Go review', edit];
      case 'go_no_go': return [t.formal_decision === 'hold' ? 'On hold. Decide: Go or No-Go' : 'Decide: Go or No-Go', formal];
      case 'proposal': return ['Complete the compliance matrix', prop];
      case 'submission': return ['Submit, then record the submission', sub];
      default: return ['Waiting for the client. Record the result', out];
    }
  };
  const rows = open.map((t) => { const [what, mine] = next(t); return { ...t, what, mine, days: daysLeft(t.closing_at) } as Row; });
  return { mine: rows.filter((r) => r.mine), others: rows.filter((r) => !r.mine), soon: rows.filter((r) => r.days !== null && r.days >= 0 && r.days <= 14 && r.stage !== 'awaiting') };
}
