import { hashPassword } from './auth';
import { q } from './db';

export const DEMO_USERS = [
  ['admin@example.test', 'Ada Admin', 'administrator', null],
  ['leader@example.test', 'Lena Leader', 'portfolio_leader', 'Water'],
  ['coordinator@example.test', 'Cora Coordinator', 'tender_coordinator', null],
  ['pm@example.test', 'Pat Manager', 'project_manager', null],
  ['reviewer@example.test', 'Remy Reviewer', 'reviewer', null],
  ['executive@example.test', 'Eva Executive', 'executive', null],
] as const;

export async function seed(password: string) {
  for (const [email, name, role, portfolio] of DEMO_USERS)
    await q(`insert into users (email, name, role, portfolio, password_hash) values ($1,$2,$3,$4,$5)
      on conflict (email) do update set password_hash = excluded.password_hash`, [email, name, role, portfolio, await hashPassword(password)]);
}
