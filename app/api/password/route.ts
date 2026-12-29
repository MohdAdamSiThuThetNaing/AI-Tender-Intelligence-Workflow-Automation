import { z } from 'zod';
import { api, body, tokenOf } from '@/lib/api';
import { sha } from '@/lib/auth';
import { changePassword } from '@/lib/users';
export const POST = api(null, async ({ req, user }) => { const a = await body(req, z.object({ current: z.string().max(200), next: z.string().max(200) })); await changePassword(user, a.current, a.next, sha(tokenOf(req)!)); }, true);
