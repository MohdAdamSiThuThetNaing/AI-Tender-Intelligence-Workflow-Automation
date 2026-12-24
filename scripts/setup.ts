// Writes .env.local once. It never overwrites an existing file.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
if (existsSync('.env.local')) console.log('.env.local already exists, so nothing was changed.');
else {
  const env = readFileSync('.env.example', 'utf8')
    .replace('DATABASE_URL=', `DATABASE_URL=postgresql://${encodeURIComponent(userInfo().username)}@localhost:5432/tender_desk`)
    .replace('DEMO_PASSWORD=', `DEMO_PASSWORD=${randomBytes(9).toString('base64url')}`);
  writeFileSync('.env.local', env, { mode: 0o600 });
  console.log('Created .env.local. Add your GEMINI_API_KEY there, then run: createdb tender_desk && npm run db:migrate && npm run db:seed');
}
