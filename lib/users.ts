import { randomBytes } from 'node:crypto';
import { audit } from './audit';
import { checkPassword, hashPassword, type User } from './auth';
import { asSystem, one, q, tx, type Db } from './db';
import { AppError, badRequest, conflict, notFound } from './errors';
import { getSettings, type Role } from './settings';
import { CLOSED } from './workflow';

export const MIN_PASSWORD = 10;
const temporary = () => randomBytes(9).toString('base64url');
type Person = { name: string; role: Role; portfolio: string | null };

export async function userList() {
  return asSystem(() => q(`select u.id, u.email, u.name, u.role, u.portfolio, u.active, u.must_change, u.last_login_at, u.created_at,
    (select count(*)::int from tenders t where t.responsible_id = u.id and t.stage <> all($1)) as open from users u order by u.active desc, u.name`, [CLOSED]));
}
async function check(p: Person, db: Db) {
  const { portfolios } = (await getSettings(db)).profile;
  if (p.portfolio && !portfolios.includes(p.portfolio)) throw badRequest(`Unknown portfolio. Use one of: ${portfolios.join(', ')}.`);
  return { ...p, portfolio: p.role === 'portfolio_leader' ? p.portfolio : null };
}
/** The first password is shown once and must be changed at the first sign-in. */
export async function addUser(by: User, x: Person & { email: string }) {
  const password = temporary(), hash = await hashPassword(password);
  await tx(async (db) => {
    const p = await check(x, db), email = x.email.trim().toLowerCase();
    if (await one('select 1 from users where email = $1', [email], db)) throw conflict('A person with this email already exists.');
    await q('insert into users (email, name, role, portfolio, password_hash, must_change) values ($1,$2,$3,$4,$5,true)', [email, p.name, p.role, p.portfolio, hash], db);
    await audit(db, by, 'User added', { detail: { email, name: p.name, role: p.role, portfolio: p.portfolio } });
  });
  return { password };
}
const load = async (db: Db, id: string) => (await one('select id, email, name, role, portfolio, active from users where id = $1 for update', [id], db)) ?? (() => { throw notFound('This person does not exist.'); })();
export async function editUser(by: User, id: string, x: Person) {
  await tx(async (db) => {
    const u = await load(db, id), p = await check(x, db);
    // Nobody can lock the last administrator out, because nobody can change the own role.
    if (id === by.id && p.role !== u.role) throw badRequest('You cannot change your own role. Ask another administrator.');
    await q('update users set name = $2, role = $3, portfolio = $4 where id = $1', [id, p.name, p.role, p.portfolio], db);
    await audit(db, by, 'User changed', { detail: { email: u.email, before: { name: u.name, role: u.role, portfolio: u.portfolio }, after: p } });
  });
}
export async function switchUser(by: User, id: string, active: boolean) {
  if (id === by.id) throw badRequest('You cannot switch off your own account.');
  await tx(async (db) => {
    const u = await load(db, id);
    if (u.active === active) return;
    await q('update users set active = $2 where id = $1', [id, active], db);
    if (!active) { await q('delete from sessions where user_id = $1', [id], db); await q('update absences set ended_at = now() where ended_at is null and (user_id = $1 or stand_in_id = $1)', [id], db); }
    await audit(db, by, active ? 'User switched on' : 'User switched off', { detail: { email: u.email, name: u.name } });
  });
}
export async function resetPassword(by: User, id: string) {
  if (id === by.id) throw badRequest('Use "Change password" in your own menu.');
  const password = temporary(), hash = await hashPassword(password);
  await tx(async (db) => {
    const u = await load(db, id);
    await q('update users set password_hash = $2, must_change = true where id = $1', [id, hash], db);
    await q('delete from sessions where user_id = $1', [id], db);
    await audit(db, by, 'Password reset', { detail: { email: u.email } });
  });
  return { password };
}
/** Ends every other session of this person. */
export async function changePassword(user: User, old: string, next: string, keep: string) {
  const u = (await one('select password_hash from users where id = $1', [user.id]))!;
  if (!(await checkPassword(old, u.password_hash))) throw new AppError(400, 'The current password is not correct.');
  if (next.length < MIN_PASSWORD) throw badRequest(`Use at least ${MIN_PASSWORD} characters.`);
  if (next === old) throw badRequest('Choose a password that differs from the current one.');
  if (next.toLowerCase().includes(user.email.split('@')[0].toLowerCase())) throw badRequest('Do not use your email name in the password.');
  const hash = await hashPassword(next);
  await tx(async (db) => { await q('update users set password_hash = $2, must_change = false where id = $1', [user.id, hash], db); await q('delete from sessions where user_id = $1 and token_hash <> $2', [user.id, keep], db); await audit(db, user, 'Password changed'); });
}
