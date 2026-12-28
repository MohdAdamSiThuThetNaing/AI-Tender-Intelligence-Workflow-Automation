import { z } from 'zod';
import { api, body } from '@/lib/api';
import { badRequest } from '@/lib/errors';
import { mail } from '@/lib/mail';
import { KINDS, testMail } from '@/lib/mail/samples';
import { dropMail } from '@/lib/mail/simulated';
import { checkMail } from '@/lib/mail/watch';

/** Puts an invented email into the simulated mailbox. It is refused when a real mailbox is connected. */
export const POST = api('tender.create', async ({ req }) => {
  if (!mail().provider?.simulated) throw badRequest('Test emails work only with the simulated mailbox.');
  const { kind } = await body(req, z.object({ kind: z.enum(KINDS as [string, ...string[]]) }));
  const m = await testMail(kind as any);
  if (!m) throw badRequest('Send a test tender first. The addendum belongs to that tender.');
  await checkMail(true); // sets the start time on first use
  await dropMail(`${Date.now()}-${kind}`, m);
  return { added: await checkMail(true) };
});
