import { z } from 'zod';
import { api, body } from '@/lib/api';
import { retryJobs, systemPage } from '@/lib/system';
export const GET = api('settings.manage', ({ user }) => systemPage(user));
export const POST = api('settings.manage', async ({ req, user }) => { const a = await body(req, z.object({ action: z.literal('retry'), id: z.string().regex(/^\d{1,18}$/).optional() })); return retryJobs(user, a.id); });
