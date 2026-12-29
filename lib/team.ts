import { can, localDay, visibility, type User } from './auth';
import { q } from './db';
import { getSettings, ROLE_LABEL } from './settings';
import { teams } from './teams';

export async function teamPage(user: User) {
  const v = await visibility(user), s = await getSettings(), c = teams(), today = await localDay();
  const absences = await q(`select a.id, a.user_id, u.name, i.name as stand_in, a.from_date::text as from_date, a.to_date::text as to_date from absences a join users u on u.id = a.user_id join users i on i.id = a.stand_in_id
    where a.ended_at is null and a.to_date >= $1 order by a.from_date`, [today]);
  const reminders = await q(`select r.id, r.kind, r.step, r.people, r.text, r.status, r.channel, r.error, r.created_at, r.sent_at, t.id as tender_id, t.code, t.title from reminders r join tenders t on t.id = r.tender_id
    where ${v.sql} and r.status <> 'dropped' order by r.created_at desc limit 300`, [v.param]);
  const users = (await q('select id, name, role from users where active order by name')).map((u) => ({ id: u.id, name: u.name, role: ROLE_LABEL[u.role as keyof typeof ROLE_LABEL], decides: s.permissions['pursuit.decide'].includes(u.role) || s.permissions['formal.decide'].includes(u.role) }));
  return { today, me: user.id, manage: await can(user, 'settings.manage'), absences, reminders, users, channel: { name: c.name, simulated: c.simulated }, rules: s.reminders };
}
