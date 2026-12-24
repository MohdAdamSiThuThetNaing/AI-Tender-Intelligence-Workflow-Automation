import { z } from 'zod';
import { api, body } from '@/lib/api';
import { audit } from '@/lib/audit';
import { one, q, tx } from '@/lib/db';
import { conflict } from '@/lib/errors';
import { enqueue } from '@/lib/jobs';
import { loadTender } from '@/lib/workflow';
const Input = z.discriminatedUnion('action', [z.object({ action: z.literal('retry') }), z.object({ action: z.literal('dismiss') }), z.object({ action: z.literal('create') }), z.object({ action: z.literal('link'), tenderId: z.uuid() })]);

/** Settles an item that the system could not finish alone. */
export const POST = api('tender.create', async ({ req, user, params }) => {
  const a = await body(req, Input);
  if (a.action === 'link') await loadTender(user, a.tenderId);
  await tx(async (db) => {
    const i = await one(`select * from intakes where id = $1 and status in ('needs_review','failed') for update`, [z.uuid().parse(params.id)], db);
    if (!i) throw conflict('This item was already handled.');
    if (a.action === 'dismiss') await q(`update intakes set status = 'dismissed', updated_at = now() where id = $1`, [i.id], db);
    else {
      await q(`update intakes set status = 'queued', target_tender_id = coalesce($2, target_tender_id), force_new = $3, updated_at = now() where id = $1`, [i.id, a.action === 'link' ? a.tenderId : null, a.action === 'create'], db);
      await enqueue(db, 'intake', i.id);
    }
    await audit(db, user, `Inbox item: ${a.action}`, { tenderId: a.action === 'link' ? a.tenderId : null, detail: { file: i.filename } });
  });
});
