import { z } from 'zod';
import { api, body } from '@/lib/api';
import { decide, goBack, improveOverview, requestCheck } from '@/lib/improve';
import { startImprovements } from '@/lib/jobs';
import { LEARNERS } from '@/lib/settings';
const agent = z.enum(LEARNERS);
const Input = z.discriminatedUnion('action', [
  z.object({ action: z.literal('check'), agent }),
  z.object({ action: z.literal('approve'), id: z.uuid(), note: z.string().trim().max(1000).optional() }),
  z.object({ action: z.literal('reject'), id: z.uuid(), note: z.string().trim().max(1000) }),
  z.object({ action: z.literal('use'), agent, version: z.number().int().min(0) }),
]);
export const GET = api('settings.manage', ({ user }) => improveOverview(user));
/** Checks an agent, decides about a suggestion, or uses an earlier version again. */
export const POST = api('settings.manage', async ({ req, user }) => {
  const a = await body(req, Input);
  if (a.action === 'check') { await requestCheck(user, a.agent); startImprovements(); }
  else if (a.action === 'use') await goBack(user, a.agent, a.version);
  else await decide(user, a.id, a.action === 'approve', a.note);
});
