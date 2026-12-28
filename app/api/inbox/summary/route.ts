import { api } from '@/lib/api';
import { summary } from '@/lib/mail/inbox';
export const GET = api(null, async ({ user }) => summary(user));
