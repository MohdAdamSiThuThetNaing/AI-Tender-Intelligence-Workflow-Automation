import { createHash, randomBytes, scrypt as _scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { one, q, type Asking, type Db } from './db';
import { AppError, forbidden } from './errors';
import { getSettings, type Permission, type Role, type Settings } from './settings';

const scrypt = promisify(_scrypt) as (p: string, s: Buffer, l: number) => Promise<Buffer>;
export type User = { id: string; email: string; name: string; role: Role; portfolio: string | null; mustChange?: boolean };
export const COOKIE = 'td_session';
const HOURS = 12;
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export async function hashPassword(p: string) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(p, salt, 64)).toString('hex')}`;
}
export async function checkPassword(p: string, stored: string) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(await scrypt(p, Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}

/** The history of sign-ins never stops a sign-in. */
const note = (userId: string | null, result: 'ok' | 'wrong' | 'blocked' | 'off') => q('insert into sign_ins (user_id, result) values ($1,$2)', [userId, result]).catch(() => {});
const tries = new Map<string, { n: number; until: number }>();
export async function login(email: string, password: string) {
  const key = email.trim().toLowerCase();
  const t = tries.get(key);
  if (t && t.n >= 8 && t.until > Date.now()) { await note((await one('select id from users where email = $1', [key]))?.id ?? null, 'blocked'); throw new AppError(429, 'Too many attempts. Try again in a few minutes.'); }
  const u = await one('select * from users where email = $1', [key]);
  const ok = u ? await checkPassword(password, u.password_hash) : (await hashPassword(password), false);
  if (!ok) {
    tries.set(key, { n: (t && t.until > Date.now() ? t.n : 0) + 1, until: Date.now() + 5 * 60_000 });
    await note(u?.id ?? null, 'wrong');
    throw new AppError(401, 'Email or password is incorrect.');
  }
  if (!u!.active) { await note(u!.id, 'off'); throw new AppError(403, 'This account is switched off. Ask an administrator.'); }
  tries.delete(key); await note(u!.id, 'ok');
  await q('update users set last_login_at = now() where id = $1', [u!.id]);
  const token = randomBytes(32).toString('base64url');
  await q(`insert into sessions values ($1, $2, now() + interval '${HOURS} hours')`, [sha(token), u!.id]);
  await q('delete from sessions where expires_at < now()');
  return { token, maxAge: HOURS * 3600 };
}
export const logout = (token: string) => q('delete from sessions where token_hash = $1', [sha(token)]);

export async function userFromToken(token?: string): Promise<User | null> {
  if (!token) return null;
  return (await one<User>(`select u.id, u.email, u.name, u.role, u.portfolio, u.must_change as "mustChange" from sessions s join users u on u.id = s.user_id
    where s.token_hash = $1 and s.expires_at > now() and u.active`, [sha(token)])) ?? null;
}

/** Today's date in the default timezone, as YYYY-MM-DD. */
export async function localDay(db?: Db) { return new Intl.DateTimeFormat('en-CA', { timeZone: (await getSettings(db)).general.defaultTimezone }).format(new Date()); }
export type Absence = { id: string; user_id: string; name: string; role: Role; portfolio: string | null; stand_in_id: string; stand_in: string };
/** People who are away today, with their stand-in. */
export const activeAbsences = async (db?: Db) => q<Absence>(`select a.id, a.user_id, u.name, u.role, u.portfolio, a.stand_in_id, i.name as stand_in from absences a join users u on u.id = a.user_id join users i on i.id = a.stand_in_id
  where a.ended_at is null and u.active and i.active and $1::date between a.from_date and a.to_date`, [await localDay(db)], db);
/** A stand-in gets only these rights, only while the person is away, and cannot pass them on. */
const LENT: Permission[] = ['pursuit.decide', 'formal.decide', 'tender.confidential'];

export async function can(user: User, p: Permission, db?: Db) {
  const roles = (await getSettings(db)).permissions[p];
  if (roles.includes(user.role)) return true;
  return LENT.includes(p) && (await activeAbsences(db)).some((a) => a.stand_in_id === user.id && roles.includes(a.role));
}
export type Decision = 'pursuit' | 'formal';
/** Whether a role may make this decision for this tender. A Portfolio Leader decides only for the own portfolio. */
export const fitsDecision = (s: Settings, kind: Decision, u: { role: Role; portfolio: string | null }, t: { portfolio?: string | null }) =>
  s.permissions[`${kind}.decide`].includes(u.role) && !(kind === 'pursuit' && u.role === 'portfolio_leader' && u.portfolio && t.portfolio && u.portfolio !== t.portfolio);
/** null: not allowed. Otherwise "instead" is the person this user stands in for, or null for the own right. */
export async function mayDecide(user: User, kind: Decision, t: { portfolio?: string | null }, db?: Db): Promise<{ instead: Absence | null } | null> {
  const s = await getSettings(db);
  if (fitsDecision(s, kind, user, t)) return { instead: null };
  const a = (await activeAbsences(db)).find((x) => x.stand_in_id === user.id && fitsDecision(s, kind, x, t));
  return a ? { instead: a } : null;
}
export async function require_(user: User, p: Permission, db?: Db) {
  if (!(await can(user, p, db))) throw forbidden();
}

/** What the database needs to know about a person. Row level security uses it (migrations/0009). */
export const asking = async (user: User): Promise<Asking> => ({ id: user.id, confidential: await can(user, 'tender.confidential') });

/**
 * The one rule for who can see which tender. Every list, page, download, export and assistant query uses it.
 * Confidential tenders are visible to roles with tender.confidential and to the responsible person.
 */
export async function visibility(user: User, alias = 't', param = 1) {
  if (await can(user, 'tender.confidential')) return { sql: `($${param}::uuid is not null)`, param: user.id };
  return { sql: `(not ${alias}.confidential or ${alias}.responsible_id = $${param}::uuid)`, param: user.id };
}
