import { api } from '@/lib/api';
import { inbox } from '@/lib/mail/inbox';
import { checkMail } from '@/lib/mail/watch';

export const GET = api('tender.create', async ({ user }) => inbox(user));
/** Checks the mailbox now instead of at the next interval. */
export const POST = api('tender.create', async () => ({ added: await checkMail(true) }));
