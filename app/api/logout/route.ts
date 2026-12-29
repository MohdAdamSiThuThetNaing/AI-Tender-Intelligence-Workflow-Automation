import { api, tokenOf } from '@/lib/api';
import { COOKIE, logout } from '@/lib/auth';
export const POST = api(null, async ({ req }) => {
  await logout(tokenOf(req)!);
  return Response.json({ ok: true }, { headers: { 'set-cookie': `${COOKIE}=; Path=/; HttpOnly; Max-Age=0` } });
}, true);
