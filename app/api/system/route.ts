import { z } from 'zod';
import { api, body } from '@/lib/api';
import { audit } from '@/lib/audit';
import { startBackup } from '@/lib/backup';
import { asSystem, q } from '@/lib/db';
import { badRequest, conflict } from '@/lib/errors';
import { errorList, heldUp, history, quality, signIns } from '@/lib/insight';
import { watchSystem } from '@/lib/monitor';
import { retryJobs, systemPage } from '@/lib/system';
export const GET = api('settings.manage', async ({ user, url }) => {
  switch (url.searchParams.get('view') ?? 'status') {
    case 'status': return systemPage(user);
    case 'held': return heldUp(user);
    case 'errors': return errorList();
    case 'signin': return signIns();
    case 'quality': return quality();
    case 'history': return history();
    default: throw badRequest('This view does not exist.');
  }
});
const Input = z.discriminatedUnion('action', [
  z.object({ action: z.literal('retry'), id: z.string().regex(/^\d{1,18}$/).optional() }),
  z.object({ action: z.literal('backup') }),
  z.object({ action: z.literal('fixed'), id: z.uuid() }),
]);
export const POST = api('settings.manage', async ({ req, user }) => {
  const a = await body(req, Input);
  if (a.action === 'retry') return retryJobs(user, a.id);
  if (a.action === 'backup') { const b = await startBackup(user); void b.done.then(() => watchSystem()).catch(() => {}); return { id: b.id }; }
  return asSystem(async () => {
    const r = await q('update app_errors set fixed_at = now() where id = $1 and fixed_at is null returning place, message', [a.id]);
    if (!r.length) throw conflict('This error is already marked as fixed.');
    await audit(undefined, user, 'Error marked as fixed', { detail: r[0] });
    await watchSystem(); // the number in the menu changes at once
    return { ok: true };
  });
});
