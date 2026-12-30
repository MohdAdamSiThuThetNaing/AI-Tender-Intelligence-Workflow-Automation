/** Shows what the database itself gives to each person when the question has no filter at all. It changes nothing. */
import { asking, type User } from '../lib/auth';
import { asUser, one, pool, q } from '../lib/db';
import { unprotected } from '../lib/system';

const count = async () => (await one('select count(*)::int as n, count(*) filter (where confidential)::int as secret from tenders'))!;
try {
  const open = await unprotected(), all = await count();
  console.log(open.length ? `\nRow level security is NOT active for: ${open.join(', ')}. Run npm run db:migrate.` : '\nRow level security is active on every table with tender data.');
  console.log(`The register has ${all.n} tenders, ${all.secret} of them confidential.\n`);
  if (!open.length) {
    const users = await q<User>('select id, email, name, role, portfolio, must_change as "mustChange" from users where active order by email');
    console.table(await Promise.all(users.map(async (u) => { const x = await asUser(await asking(u), count); return { person: u.email, sees: x.n, confidential: x.secret }; })));
    if (!all.secret) console.log('Mark a tender as confidential in the app and run this again to see the difference.');
  }
  process.exitCode = open.length ? 1 : 0;
} catch (e: any) { console.error('The check failed:', e.message); process.exitCode = 1; } finally { await pool().end(); }
