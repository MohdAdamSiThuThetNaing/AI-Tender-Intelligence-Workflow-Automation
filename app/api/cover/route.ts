import { z } from 'zod';
import { api, body } from '@/lib/api';
import { audit } from '@/lib/audit';
import { can, localDay } from '@/lib/auth';
import { one, q, tx } from '@/lib/db';
import { badRequest, forbidden } from '@/lib/errors';

const day = z.iso.date('Choose a date.');
/** A person says who decides while they are away. An administrator can do it for everyone. */
export const POST = api(null, async ({ req, user }) => {
  const a = await body(req, z.object({ userId: z.uuid(), standInId: z.uuid('Choose a stand-in.'), from: day, to: day }));
  if (a.userId !== user.id && !(await can(user, 'settings.manage'))) throw forbidden('You can set a stand-in only for yourself.');
  if (a.userId === a.standInId) throw badRequest('Choose another person as the stand-in.');
  if (a.to < a.from) throw badRequest('The last day is before the first day.');
  if (Date.parse(a.to) - Date.parse(a.from) > 92 * 86_400_000) throw badRequest('Choose at most three months.');
  await tx(async (db) => {
    await q('select pg_advisory_xact_lock(7004)', [], db);
    if (a.to < (await localDay(db))) throw badRequest('These days have already passed.');
    const names = await q('select id, name from users where active and id = any($1)', [[a.userId, a.standInId]], db);
    if (names.length !== 2) throw badRequest('This person does not exist.');
    const hit = await one(`select a.*, u.name from absences a join users u on u.id = a.user_id where ended_at is null and from_date <= $2 and to_date >= $1 and (user_id = any($3)) order by (user_id = $4) desc limit 1`, [a.from, a.to, [a.userId, a.standInId], a.userId], db);
    if (hit) throw badRequest(hit.user_id === a.userId ? `${hit.name} already has a stand-in on these days.` : `${hit.name} is also away on these days. Choose another person.`);
    const busy = await one('select u.name from absences a join users u on u.id = a.user_id where ended_at is null and stand_in_id = $3 and from_date <= $2 and to_date >= $1 limit 1', [a.from, a.to, a.userId], db);
    if (busy) throw badRequest(`This person already stands in for ${busy.name} on these days.`);
    await q('insert into absences (user_id, stand_in_id, from_date, to_date, created_by) values ($1,$2,$3,$4,$5)', [a.userId, a.standInId, a.from, a.to, user.id], db);
    await audit(db, user, 'Stand-in set', { detail: { away: names.find((n) => n.id === a.userId)!.name, standIn: names.find((n) => n.id === a.standInId)!.name, from: a.from, to: a.to } });
  });
});
