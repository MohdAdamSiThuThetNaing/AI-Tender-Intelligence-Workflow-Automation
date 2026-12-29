import { z } from 'zod';
import { ASKABLE } from '@/lib/agents/registry';
import { api, body } from '@/lib/api';
import { q } from '@/lib/db';
import { badRequest } from '@/lib/errors';
import { loadTender } from '@/lib/workflow';
const Input = z.object({ question: z.string().trim().min(2).max(2000), answer: z.string().trim().min(1).max(8000), agent: z.enum(ASKABLE).default('assistant'), good: z.boolean(), note: z.string().trim().max(1000).optional(), tenderId: z.uuid().optional() });
export const POST = api(null, async ({ req, user }) => {
  const i = await body(req, Input);
  if (!i.good && !i.note) throw badRequest('Write what was wrong, or what the answer should say.');
  if (i.tenderId) await loadTender(user, i.tenderId); // the person must be allowed to see it
  await q('insert into answer_feedback (user_id, tender_id, asked, question, answer, good, note) values ($1,$2,$3,$4,$5,$6,$7)', [user.id, i.tenderId ?? null, i.agent, i.question, i.answer, i.good, i.note || null]);
});
