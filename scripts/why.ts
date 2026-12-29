/** Explains why files need help. It only reads: it changes nothing, calls no AI service, and prints no key and no password. Run: npx tsx --env-file=.env.local scripts/why.ts */
import { execSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { pool, q } from '../lib/db';
import { findMatch, names } from '../lib/match';
import { parseFile } from '../lib/parse';

const sh = (c: string) => { try { return execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
const time = (d: Date | null) => (d ? new Date(d).toLocaleTimeString('en-GB') : '-');

async function main() {
  console.log('1. Programs that may read the files');
  try { console.log(`   Build made: ${time(statSync('.next/BUILD_ID').mtime)} ${statSync('.next/BUILD_ID').mtime.toDateString()}`); } catch { console.log('   No build found.'); }
  const rows = sh('ps -axo pid=,lstart=,command=').split('\n').filter((l) => /next-server|next start|next dev|next\/dist\/bin/.test(l) && !/grep|scripts\/why/.test(l));
  for (const l of rows) { const pid = l.trim().split(/\s+/)[0]; console.log(`   ${l.trim().slice(0, 120)}\n      folder: ${sh(`lsof -a -p ${pid} -d cwd -Fn`).split('\n').find((x) => x.startsWith('n'))?.slice(1) ?? '?'}\n      port: ${sh(`lsof -a -p ${pid} -iTCP -sTCP:LISTEN -P -n -Fn`).split('\n').filter((x) => x.startsWith('n')).join(' ') || 'none'}`); }
  if (!rows.length) console.log('   The app is not running.');
  const db = (await q('select current_database() as d'))[0].d;
  console.log(`   Database: ${db}`);
  for (const c of await q(`select pid, client_port, backend_start, state from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() order by backend_start`)) console.log(`   connection from ${time(c.backend_start)}, ${c.state}, local port ${c.client_port}, program ${sh(`lsof -nP -iTCP:${Number(c.client_port)} -Fp`).split('\n').filter((x) => x.startsWith('p')).map((x) => x.slice(1)).join(' ')}`);

  console.log('\n2. Tenders');
  const tenders = await q('select code, reference, created_at from tenders order by code');
  for (const t of tenders) console.log(`   ${t.code}  ${t.reference ?? 'NO REFERENCE'}  registered ${time(t.created_at)}`);

  console.log('\n3. Files, in the order they were read');
  for (const r of await q(`select label, status, provider, started_at, finished_at, summary, error from agent_runs where agent = 'watcher' order by started_at`)) console.log(`   ${time(r.started_at)} to ${time(r.finished_at)}  ${String(r.label).slice(0, 62)}\n      ${r.status}, ${r.provider}: ${r.error ?? r.summary}`);

  console.log('\n4. The files that need help, checked again with the code in this folder');
  for (const i of await q(`select i.filename, i.category, i.status, i.attempted, d.content from (select *, 0 as attempted from intakes) i join documents d on d.id = i.document_id where i.status = 'needs_review' order by i.created_at`)) {
    const p = await parseFile({ filename: i.filename, content: i.content } as never).catch((e: Error) => ({ status: 'error', text: '', error: e.message })) as { status: string; text: string; error?: string };
    const m = await findMatch(undefined, { hashes: ['-'], text: p.text });
    console.log(`   ${i.filename}\n      category ${i.category}, text ${p.status}, ${p.text.length} characters, names: ${tenders.filter((t) => names(p.text, t.reference)).map((t) => t.code).join(', ') || 'no tender'}\n      this code finds: ${m ? `${m.tender.code}. ${m.why}` : 'NOTHING'}\n      reference in the text: ${JSON.stringify(p.text.match(/.{0,20}RFP.{0,40}/)?.[0] ?? 'none')}`);
  }
  await pool().end();
}
main().catch((e) => { console.error(e.message); process.exit(1); });
