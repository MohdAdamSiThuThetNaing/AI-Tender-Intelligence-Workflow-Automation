import { activeAbsences, fitsDecision, visibility, type User } from './auth';
import { asSystem, q, type Row } from './db';
import { getSettings, ROLE_LABEL, type Permission } from './settings';
import { CLOSED } from './workflow';

export type Held = { key: string; tenderId: string | null; what: string; why: string; who: string; since: string; bad: boolean };
const DAY = 86_400_000;
/** Everything that keeps a tender from moving on, who can solve it, and since when. The oldest problem comes first. */
export const heldUp = (user: User) => asSystem(async (): Promise<Held[]> => {
  const s = await getSettings(), v = await visibility(user), now = Date.now(), out: Held[] = [];
  const users = await q('select id, name, role, portfolio from users where active order by name'), away = await activeAbsences();
  const name = (u: Row) => { const a = away.find((x) => x.user_id === u.id); return a ? `${a.stand_in} (for ${u.name})` : u.name; };
  const list = (f: (u: Row) => boolean) => users.filter(f).map(name).join(', ') || 'Nobody has this right. Check Settings';
  const may = (p: Permission) => list((u) => s.permissions[p].includes(u.role));
  const rows = await q(`select t.*, (${v.sql}) is true as seen, (select min(created_at) from changes c where c.tender_id = t.id and c.status = 'conflict') as conflict_at, (select min(created_at) from addenda a where a.tender_id = t.id and a.reviewed_at is null) as addendum_at from tenders t where t.stage <> all($2)`, [v.param, CLOSED]);
  for (const t of rows) {
    const add = (why: string, who: string, since: Date | string, bad = false) => out.push({ key: `${t.id}${why}`, tenderId: t.seen ? t.id : null, what: t.seen ? `${t.code} ${t.title}` : `${t.code} Confidential tender`, why, who, since: new Date(since).toISOString(), bad });
    const own = users.filter((u) => u.id === t.responsible_id).map(name)[0], age = (now - +t.stage_since) / DAY;
    if (t.closing_at && +t.closing_at < now && t.stage !== 'awaiting') add('The closing date passed and no submission is recorded', own ?? may('tender.edit'), t.closing_at, true);
    if (t.sync_status === 'failed') add('The folder could not be synchronised', 'Administrator, under Failed work', t.updated_at, true);
    if (t.conflict_at) add('Two sources disagree and nobody chose the right value', may('tender.edit'), t.conflict_at);
    if (t.addendum_at) add('Nobody has read an addendum', may('tender.edit'), t.addendum_at);
    if (!t.closing_at) add('The closing date is not known', may('tender.edit'), t.created_at);
    if (t.stage === 'identified' && age > 1 / 24) add('The first assessment did not finish', 'Administrator, under Parts of the system', t.stage_since, true);
    if (t.stage === 'pursuit' && age * 24 >= s.reminders.firstHours) t.pursuit_decision === 'more_info' ? add('More information was requested', may('tender.edit'), t.stage_since) : add('Waiting for the decision to pursue or decline', list((u) => fitsDecision(s, 'pursuit', u as any, t)), t.stage_since);
    if (t.stage === 'go_no_go' && age * 24 >= s.reminders.firstHours) add(t.formal_decision === 'hold' ? 'On hold' : 'Waiting for the Go or No-Go decision', list((u) => fitsDecision(s, 'formal', u as any, t)), t.stage_since);
    if (['administration', 'go_no_go', 'proposal', 'submission'].includes(t.stage) && !own) add('No responsible person', may('tender.edit'), t.stage_since);
    if (['administration', 'proposal', 'submission'].includes(t.stage) && age >= 7) add('No progress for a week or more', own ?? may('tender.edit'), t.stage_since);
    if (t.stage === 'awaiting' && age >= 60) add('No result after 60 days. Ask the client', own ?? may('outcome.record'), t.stage_since);
  }
  const files = await q(`select i.id, i.filename, i.status, i.error, i.updated_at, app_hidden.n = 0 as seen from intakes i, lateral (select count(*) as n from tenders t where t.id = any(app_intake_tenders(i.target_tender_id, i.result)) and (${v.sql}) is not true) app_hidden where i.status in ('needs_review','failed')`, [v.param]);
  for (const f of files) out.push({ key: f.id, tenderId: null, what: f.seen ? f.filename : 'A file of a confidential tender', why: f.status === 'failed' ? 'The file could not be read' : 'The file needs a person', who: may('tender.create'), since: f.updated_at.toISOString(), bad: f.status === 'failed' });
  return out.sort((a, b) => Number(b.bad) - Number(a.bad) || a.since.localeCompare(b.since));
});

/** Weeks start on Monday in the default timezone. Tests are left out. */
export const quality = () => asSystem(async () => {
  const tz = (await getSettings()).general.defaultTimezone;
  return q(`with w as (select generate_series(date_trunc('week', now() at time zone $1) - interval '7 weeks', date_trunc('week', now() at time zone $1), interval '1 week') as d)
    select to_char(w.d, 'YYYY-MM-DD') as week,
      (select count(*)::int from tenders x where date_trunc('week', x.created_at at time zone $1) = w.d) as tenders,
      (select count(*)::int from changes x where x.origin = 'person' and x.new_value is not null and x.old_value is not null and date_trunc('week', x.created_at at time zone $1) = w.d) as corrected,
      (select count(*)::int from answer_feedback x where x.good and date_trunc('week', x.created_at at time zone $1) = w.d) as good,
      (select count(*)::int from answer_feedback x where not x.good and date_trunc('week', x.created_at at time zone $1) = w.d) as wrong,
      (select count(*)::int from agent_runs x where not x.test and date_trunc('week', x.started_at at time zone $1) = w.d) as runs,
      (select count(*)::int from agent_runs x where not x.test and x.status = 'failed' and date_trunc('week', x.started_at at time zone $1) = w.d) as failed
    from w order by w.d desc`, [tz]);
});
export const signIns = () => asSystem(async () => ({
  people: (await q(`select u.id, u.name, u.email, u.role, u.active, u.last_login_at, (select count(*)::int from sign_ins s where s.user_id = u.id and s.result in ('wrong','blocked') and s.created_at > now() - interval '7 days') as wrong,
    (select max(created_at) from sign_ins s where s.user_id = u.id and s.result in ('wrong','blocked')) as last_wrong, (select count(*)::int from sessions s where s.user_id = u.id and s.expires_at > now()) as open from users u order by wrong desc, u.last_login_at desc nulls last`)).map((u) => ({ ...u, role: ROLE_LABEL[u.role as keyof typeof ROLE_LABEL] })),
  unknown: (await q(`select count(*)::int as n from sign_ins where user_id is null and created_at > now() - interval '7 days'`))[0].n as number,
}));
export const errorList = () => asSystem(() => q(`select e.*, u.name as person from app_errors e left join users u on u.id = e.user_id where e.fixed_at is null order by e.last_at desc limit 200`));
export const history = () => asSystem(() => q(`select id, name, state, text, started_at, ended_at, told_at from problems where started_at > now() - interval '30 days' or ended_at is null order by started_at desc limit 300`));
