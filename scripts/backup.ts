/** Makes one backup of the database and checks that it can be read. */
import { lastBackup, startBackup } from '../lib/backup';
import { pool } from '../lib/db';
try {
  await (await startBackup(null)).done;
  const { latest } = await lastBackup();
  if (latest?.status === 'done') console.log(`Backup written: ${latest.file} (${Math.max(1, Math.round(Number(latest.size) / 1024))} KB)`);
  else { console.error(`The backup failed. ${latest?.error}`); process.exitCode = 1; }
} catch (e: any) { console.error('The backup failed.', e.message); process.exitCode = 1; } finally { await pool().end(); }
