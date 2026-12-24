import { z } from 'zod';
import { body, failure, sameOrigin } from '@/lib/api';
import { COOKIE, login } from '@/lib/auth';
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { email, password } = await body(req, z.object({ email: z.string().max(200), password: z.string().max(200) }));
    const s = await login(email, password);
    const secure = new URL(req.url).protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
    return Response.json({ ok: true }, { headers: { 'set-cookie': `${COOKIE}=${s.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${s.maxAge}${secure ? '; Secure' : ''}` } });
  } catch (e) { return failure(e, req); }
}
