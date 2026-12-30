import { z } from 'zod';
import { COOKIE, asking, require_, userFromToken, type User } from './auth';
import { asUser } from './db';
import { logError } from './errorlog';
import { AppError, badRequest } from './errors';
import { kick } from './jobs';
import type { Permission } from './settings';

export const tokenOf = (req: Request) => req.headers.get('cookie')?.match(new RegExp(`(?:^|; )${COOKIE}=([^;]+)`))?.[1];
type Ctx = { req: Request; user: User; params: Record<string, string>; url: URL };

/** Every API route goes through here: session, same-origin check, permission, and safe error messages. */
export function api(needs: Permission | null, fn: (c: Ctx) => Promise<unknown>, beforeNewPassword = false) {
  return async (req: Request, ctx?: { params: Promise<any> }) => {
    let user: User | null = null;
    try {
      const url = new URL(req.url);
      if (req.method !== 'GET') sameOrigin(req);
      const me = user = await userFromToken(tokenOf(req));
      if (!me) throw new AppError(401, 'Please sign in.', 'unauthenticated');
      if (me.mustChange && !beforeNewPassword) throw new AppError(403, 'Choose your own password first.', 'password');
      if (needs) await require_(me, needs);
      const params = (await ctx?.params) ?? {}, out = await asUser(await asking(me), () => fn({ req, user: me, url, params }));
      if (req.method !== 'GET') kick();
      return out instanceof Response ? out : Response.json(out ?? { ok: true });
    } catch (e) { return failure(e, req, user?.id); }
  };
}
export function sameOrigin(req: Request) {
  const o = req.headers.get('origin'), host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (o && host && new URL(o).host !== host) throw new AppError(403, 'Request from another site was blocked.', 'forbidden');
}
export function failure(e: unknown, req: Request, userId?: string) {
  if (e instanceof AppError) return Response.json({ error: { code: e.code, message: e.message } }, { status: e.status });
  if (e instanceof z.ZodError) return Response.json({ error: { code: 'bad_request', message: e.issues[0]?.message ?? 'Invalid input.', fields: e.issues.map((i) => i.path.join('.')) } }, { status: 400 });
  const id = crypto.randomUUID().slice(0, 8);
  console.error(JSON.stringify({ level: 'error', id, at: new Date().toISOString(), method: req.method, path: new URL(req.url).pathname, message: (e as Error)?.message, stack: (e as Error)?.stack }));
  void logError('api', `${req.method} ${new URL(req.url).pathname}`, e, { ref: id, userId });
  return Response.json({ error: { code: 'internal', message: `Something went wrong. Nothing was changed. Error number: ${id}` } }, { status: 500 });
}
export async function body<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  let j: unknown;
  try { j = await req.json(); } catch { throw badRequest('The request is not valid JSON.'); }
  return schema.parse(j);
}
export const file = (content: Buffer | string, name: string, mime: string) => new Response(content as BodyInit, { headers: {
  'content-type': mime, 'content-disposition': `attachment; filename*=UTF-8\'\'${encodeURIComponent(name)}`, 'content-security-policy': 'sandbox', 'cache-control': 'private, no-store' } });
