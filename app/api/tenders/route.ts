import { z } from 'zod';
import { api, body } from '@/lib/api';
import { audit } from '@/lib/audit';
import { one, q, tx } from '@/lib/db';
import { conflict } from '@/lib/errors';
import { enqueue } from '@/lib/jobs';
import { readWaiting } from '@/lib/intake';
import { findMatch } from '@/lib/match';
import { listTenders } from '@/lib/register';
import { editFields } from '@/lib/workflow';

export const GET = api(null, async ({ user, url }) => ({ tenders: await listTenders(user, Object.fromEntries(url.searchParams)) }));

const s = z.string().trim().max(4000).optional();
const Input = z.object({ title: z.string().trim().min(3, 'Enter a title.').max(300), reference: s, client: s, closing: s, location: s, portfolio: s, scope: s, allowSimilar: z.boolean().optional() });
/** Registers an opportunity by hand, for example before the documents arrive. */
export const POST = api('tender.create', async ({ req, user }) => {
  const { allowSimilar, ...f } = await body(req, Input);
  const made = await tx(async (db) => {
    await q('select pg_advisory_xact_lock(7001)', [], db);
    const m = await findMatch(db, { ...f, hashes: [] });
    if (m && (m.certain || !allowSimilar)) throw conflict(`${m.certain ? 'This tender is already registered' : 'This may already be registered'} as ${m.tender.code}. ${m.why}`);
    const t = (await one(`insert into tenders (title, source, created_by) values ($1,'Entered by hand',$2) returning *`, [f.title, user.id], db))!;
    const { title, ...rest } = f;
    await editFields(db, t, Object.fromEntries(Object.entries(rest).filter(([, v]) => v)) as Record<string, string>, 'person');
    await audit(db, user, 'Tender registered', { tenderId: t.id, detail: { from: 'Entered by hand' } });
    await enqueue(db, 'assess', t.id);
    return { id: t.id, code: t.code };
  });
  await readWaiting([made.id]);
  return Response.json(made, { status: 201 });
});
