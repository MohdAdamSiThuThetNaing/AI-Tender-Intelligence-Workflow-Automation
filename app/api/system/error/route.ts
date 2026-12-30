import { z } from 'zod';
import { api, body } from '@/lib/api';
import { logError } from '@/lib/errorlog';
const seen = new Map<string, { n: number; until: number }>();
/** An error that happened in the browser of a signed-in person. At most 20 an hour from one person are kept. */
export const POST = api(null, async ({ req, user }) => {
  const e = await body(req, z.object({ message: z.string().min(1).max(500), path: z.string().startsWith('/').max(200) }));
  const s = seen.get(user.id), n = s && s.until > Date.now() ? s : { n: 0, until: Date.now() + 3_600_000 };
  n.n++; seen.set(user.id, n);
  if (n.n <= 20) await logError('browser', e.path, new Error(e.message), { userId: user.id });
}, true);
