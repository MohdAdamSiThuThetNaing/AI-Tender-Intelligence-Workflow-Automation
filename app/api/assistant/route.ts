import { z } from 'zod';
import { ASKABLE } from '@/lib/agents/registry';
import { api, body } from '@/lib/api';
import { ask } from '@/lib/assistant';
import { AppError } from '@/lib/errors';
import { isAiError, plain } from '@/lib/label';
const Input = z.object({ question: z.string().trim().min(2, 'Write a question.').max(2000), tenderId: z.uuid().optional(), agent: z.enum(ASKABLE).optional(), history: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().max(8000) })).max(20).default([]) });
export const POST = api(null, async ({ req, user }) => {
  const i = await body(req, Input);
  try { return await ask(user, i.question, i.history, i.tenderId, { agent: i.agent }); }
  catch (e: any) { if (isAiError(e)) throw new AppError(503, `${plain(e.message)} Try again in a moment.`, 'ai_unavailable'); throw e; }
});
