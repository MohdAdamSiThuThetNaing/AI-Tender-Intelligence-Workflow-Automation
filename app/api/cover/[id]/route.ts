import { z } from 'zod';
import { api } from '@/lib/api';
import { audit } from '@/lib/audit';
import { can } from '@/lib/auth';
import { one, tx } from '@/lib/db';
import { forbidden, notFound } from '@/lib/errors';
/** Ends an absence now. The stand-in loses the right at once. */
export const POST = api(null, async ({ user, params }) => {
  const a = z.uuid().safeParse(params.id).success && (await one('select * from absences where id = $1 and ended_at is null', [params.id]));
  if (!a) throw notFound('This absence has already ended.');
  if (a.user_id !== user.id && !(await can(user, 'settings.manage'))) throw forbidden();
  await tx(async (db) => { if (await one('update absences set ended_at = now() where id = $1 and ended_at is null returning id', [a.id], db)) await audit(db, user, 'Stand-in ended', { detail: { id: a.id } }); });
});
