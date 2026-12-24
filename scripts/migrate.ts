import { migrate } from '../lib/migrate';
import { pool } from '../lib/db';
migrate().then((n) => { console.log(n.length ? `Applied: ${n.join(', ')}` : 'Database is already up to date.'); return pool().end(); })
  .catch((e) => { console.error('Migration failed:', e.message); process.exit(1); });
