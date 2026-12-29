import { api } from '@/lib/api';
import { checkReminders } from '@/lib/remind';
import { teamPage } from '@/lib/team';
export const GET = api(null, async ({ user }) => teamPage(user));
/** Checks now instead of in the next minute. */
export const POST = api('tender.edit', async () => ({ sent: await checkReminders() }));
