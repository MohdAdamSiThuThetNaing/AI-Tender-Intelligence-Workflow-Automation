import { createHash, randomBytes, scrypt as _scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { one, q, type Db } from './db';
import { AppError, forbidden } from './errors';
import { getSettings, type Permission, type Role } from './settings';

const scrypt = promisify(_scrypt) as (p: string, s: Buffer, l: number) => Promise<Buffer>;
export type User = { id: string; email: string; name: string; role: Role; portfolio: string | null };
export const COOKIE = 'td_session';
const HOURS = 12;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export async function hashPassword(p: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(p, salt, 64)).toString('hex')}`;
}
export async function checkPassword(p: string, stored: string) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(await scrypt(p, Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}

const tries = new Map<string, { n: number; until: number }>();
export async function login(email: string, password: string) {
  const key = email.trim().toLowerCase();
  const t = tries.get(key);
  if (t && t.n >= 8 && t.until > Date.now()) throw new AppError(429, 'Too many attempts. Try again in a few minutes.');
  const u = await one('select * from users where email = $1', [key]);
  const ok = u ? await checkPassword(password, u.password_hash) : (await hashPassword(password), false);
  if (!ok) {
    tries.set(key, { n: (t && t.until > Date.now() ? t.n : 0) + 1, until: Date.now() + 5 * 60_000 });
    throw new AppError(401, 'Email or password is incorrect.');
  }
  tries.delete(key);
  const token = randomBytes(32).toString('base64url');
  await q(`insert into sessions values ($1, $2, now() + interval '${HOURS} hours')`, [sha(token), u!.id]);
  await q('delete from sessions where expires_at < now()');
  return { token, maxAge: HOURS * 3600 };
}
export const logout = (token: string) => q('delete from sessions where token_hash = $1', [sha(token)]);

export async function userFromToken(token?: string): Promise<User | null> {
  if (!token) return null;
  return (await one<User>(`select u.id, u.email, u.name, u.role, u.portfolio from sessions s join users u on u.id = s.user_id
    where s.token_hash = $1 and s.expires_at > now()`, [sha(token)])) ?? null;
}

export async function can(user: User, p: Permission, db?: Db) {
  return (await getSettings(db)).permissions[p].includes(user.role);
}
export async function require_(user: User, p: Permission, db?: Db) {
  if (!(await can(user, p, db))) throw forbidden();
}

/**
 * The one rule for who can see which tender. Every list, page, download, export and assistant query uses it.
 * Confidential tenders are visible to roles with tender.confidential and to the responsible person.
 */
export async function visibility(user: User, alias = 't', param = 1) {
  if (await can(user, 'tender.confidential')) return { sql: `($${param}::uuid is not null)`, param: user.id };
  return { sql: `(not ${alias}.confidential or ${alias}.responsible_id = $${param}::uuid)`, param: user.id };
}
