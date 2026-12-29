import { mkdtempSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
// Tests use their own database. The name must end in _test, so a wrong setting can never erase real data.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? `postgresql://${userInfo().username}@localhost:5432/tender_desk_test`;
if (!new URL(process.env.DATABASE_URL).pathname.endsWith('_test')) throw new Error('The test database name must end in _test.');
process.env.JOBS = 'manual';
process.env.AI_RETRY_MS = '1';
process.env.SHAREPOINT_SIM_DIR = mkdtempSync(join(tmpdir(), 'sp-'));
delete process.env.GEMINI_API_KEY;

import { COOKIE, login } from '@/lib/auth';
import { q } from '@/lib/db';
import { runJobs } from '@/lib/jobs';
import { migrate } from '@/lib/migrate';
import { seed } from '@/lib/seed';
import * as actions from '@/app/api/tenders/[id]/actions/route';
import * as detail from '@/app/api/tenders/[id]/route';
import * as intake from '@/app/api/intake/route';

const cookies: Record<string, string> = {};
export async function reset() {
  await q('drop schema public cascade'); await q('create schema public');
  await migrate(); await seed('test-password-1');
  for (const who of ['admin', 'leader', 'coordinator', 'pm', 'reviewer', 'executive']) cookies[who] = `${COOKIE}=${(await login(`${who}@example.test`, 'test-password-1')).token}`;
}
/** Calls a real API route handler as one of the demo users. */
export async function http(who: string | null, handler: any, o: { json?: unknown; form?: FormData; raw?: Uint8Array; id?: string; query?: string; method?: string; headers?: Record<string, string> } = {}) {
  const req = new Request(`http://localhost:3100/api${o.query ?? ''}`, { method: o.method ?? (o.json || o.form || o.raw ? 'POST' : 'GET'), headers: { ...(who ? { cookie: cookies[who] } : {}), ...o.headers }, body: (o.raw as BodyInit) ?? o.form ?? (o.json ? JSON.stringify(o.json) : undefined) });
  const res: Response = await handler(req, { params: Promise.resolve({ id: o.id }) });
  const type = res.headers.get('content-type') ?? '';
  return { status: res.status, data: type.includes('json') && !res.headers.get('content-disposition') ? await res.json() : Buffer.from(await res.arrayBuffer()) } as { status: number; data: any };
}
export async function drain() { await q(`update jobs set run_at = now() where status = 'queued'`); await runJobs(); }
export async function upload(files: Record<string, Buffer>, tenderId?: string, who = 'coordinator') {
  const form = new FormData();
  for (const [n, c] of Object.entries(files)) form.append('files', new File([new Uint8Array(c)], n));
  if (tenderId) form.append('tenderId', tenderId);
  const r = await http(who, intake.POST, { form });
  await runJobs();
  return Promise.all((r.data.ids ?? []).map(async (id: string) => (await q('select * from intakes where id = $1', [id]))[0]));
}
export const get = async (id: string, who = 'coordinator') => (await http(who, detail.GET, { id })).data;
/** Performs an action with the current version, then runs the background jobs. */
export async function act(who: string, id: string, a: object, run = true) {
  const { version } = (await q('select version from tenders where id = $1', [id]))[0];
  const r = await http(who, actions.POST, { id, json: { version, ...a } });
  if (run) await runJobs();
  return r;
}
export const tenderBy = async (ref: string) => (await q('select * from tenders where reference = $1', [ref]))[0];
