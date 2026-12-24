import { DEMO_USERS, seed } from '../lib/seed';
import { pool } from '../lib/db';
const pw = process.env.DEMO_PASSWORD;
if (!pw || pw.length < 10) { console.error('DEMO_PASSWORD in .env.local must have at least 10 characters.'); process.exit(1); }
await seed(pw);
console.log('Demo users (the password is DEMO_PASSWORD in .env.local):');
for (const [email, , role] of DEMO_USERS) console.log(`  ${email.padEnd(28)} ${role}`);
await pool().end();
