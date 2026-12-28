import { z } from 'zod';
import { api } from '@/lib/api';
import { one, q } from '@/lib/db';
import { notFound } from '@/lib/errors';
import { oneMail } from '@/lib/mail/inbox';
import { parseEmail } from '@/lib/parse';

const load = async (user: any, id: string) => { const m = z.uuid().safeParse(id).success && (await oneMail(user, id)); if (!m) throw notFound('Email not found.'); return m; };
/** The text of one email and the names of its attachments. */
export const GET = api('tender.create', async ({ user, params }) => {
  const m = await load(user, params.id);
  const d = m.intake_id && (await one('select d.content from intakes i join documents d on d.id = i.document_id where i.id = $1', [m.intake_id]));
  const e = d ? await parseEmail(d.content).catch(() => null) : null;
  return { text: e ? e.text.split('\n\n').slice(1).join('\n\n').slice(0, 20_000) : m.preview, attachments: e?.attachments.map((a) => ({ name: a.filename, size: a.content.length })) ?? [] };
});
/** Marks the email as opened. */
export const POST = api('tender.create', async ({ user, params }) => { await load(user, params.id); await q('update mails set opened_at = coalesce(opened_at, now()) where id = $1', [params.id]); });
