import { audit } from './audit';
import { visibility, type User } from './auth';
import { q, tx, type Row } from './db';
import { badRequest } from './errors';
import { enqueue } from './jobs';
import { getSettings } from './settings';
import { findMatch } from './match';
import { STAGES, editFields, type Stage } from './workflow';

export type Filter = { search?: string; stage?: string; sort?: string; closing?: string };
const SORT: Record<string, string> = { closing: '(t.closing_at < now()), t.closing_at nulls last', newest: 't.created_at desc', score: 't.score desc nulls last', client: 't.client nulls last' };

export async function listTenders(user: User, f: Filter = {}) {
  const v = await visibility(user);
  const p: unknown[] = [v.param], w = [v.sql];
  if (f.search) { p.push(`%${f.search.replace(/[%_\\]/g, '\\$&')}%`); w.push(`(t.title ilike $${p.length} or t.client ilike $${p.length} or t.reference ilike $${p.length} or t.code ilike $${p.length})`); }
  if (f.stage === 'open') w.push(`t.stage not in ('won','lost','withdrawn','declined')`);
  else if (f.stage && f.stage in STAGES) { p.push(f.stage); w.push(`t.stage = $${p.length}`); }
  if (f.closing && Number(f.closing) > 0) { p.push(Number(f.closing)); w.push(`t.closing_at between now() and now() + make_interval(days => $${p.length}::int)`); }
  return q(`select t.*, u.name as responsible, s.submitted_at from tenders t left join users u on u.id = t.responsible_id left join submissions s on s.tender_id = t.id
    where ${w.join(' and ')} order by ${SORT[f.sort ?? ''] ?? SORT.closing}, t.code`, p);
}

/** In Excel, these columns can be edited. All other columns belong to the application. */
const EDIT = { Title: 'title', Reference: 'reference', Client: 'client', Location: 'location', Portfolio: 'portfolio' } as const;
const COLS = ['Tender ID', ...Object.keys(EDIT), 'Responsible', 'Closing (UTC)', 'Stage', 'Score', 'Recommendation', 'Pursuit decision', 'Formal decision', 'Folder', 'Submitted (UTC)', 'Outcome', 'Last updated', 'Record version'];
const utc = (d: any) => (d ? new Date(d).toISOString().slice(0, 16).replace('T', ' ') : null);
/** Stops text such as "=1+1" from a tender document being run as a formula if the file is later saved as CSV. */
const safe = (v: any) => (typeof v === 'string' && /^[=+\-@\t]/.test(v) ? `'${v}` : v);

export async function exportRegister(user: User) {
  const Excel = (await import('exceljs')).default;
  const wb = new Excel.Workbook(), ws = wb.addWorksheet('Tender Register', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = COLS.map((h) => ({ header: h, width: h === 'Title' || h === 'Folder' ? 45 : 18 }));
  for (const t of await listTenders(user, { sort: 'newest' }))
    ws.addRow([t.code, t.title, t.reference, t.client, t.location, t.portfolio, t.responsible, utc(t.closing_at), STAGES[t.stage as Stage], t.score, t.recommendation, t.pursuit_decision, t.formal_decision, t.folder_path, utc(t.submitted_at), ['won', 'lost', 'withdrawn'].includes(t.stage) ? STAGES[t.stage as Stage] : null, utc(t.updated_at), t.version].map(safe));
  ws.getRow(1).font = { bold: true };
  ws.autoFilter = { from: 'A1', to: { row: 1, column: COLS.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/**
 * Reads an Excel register.
 * - Row unknown: a new tender, unless it matches one that exists.
 * - Row version equals the database version: nobody changed the record since the export, so the Excel edit is accepted.
 * - Row version is older or missing: both sides may have changed, so the difference becomes a conflict for a person.
 * Stage, decisions, score and dates of approval are never read from Excel.
 */
export async function importRegister(user: User, content: Buffer) {
  const Excel = (await import('exceljs')).default;
  const wb = new Excel.Workbook();
  try { await wb.xlsx.load(content as any); } catch { throw badRequest('This is not a readable Excel (.xlsx) file.'); }
  const ws = wb.worksheets[0];
  const head = new Map<string, number>();
  ws?.getRow(1).eachCell((c, i) => head.set(c.text.trim().toLowerCase(), i));
  const cell = (row: any, h: string) => { const i = head.get(h.toLowerCase()); return (i ? row.getCell(i).text.trim().replace(/^'(?=[=+\-@])/, '') : '') || null; };
  if (!head.has('title')) throw badRequest('The first row must contain a "Title" column.');
  const sum = { created: 0, updated: 0, conflicts: 0, unchanged: 0, skipped: [] as string[] };
  const { portfolios } = (await getSettings()).profile;
  await tx(async (db) => {
    await q('select pg_advisory_xact_lock(7001)', [], db);
    for (let i = 2; i <= ws.rowCount; i++) {
      const row = ws.getRow(i);
      const v = Object.fromEntries(Object.entries(EDIT).map(([h, f]) => [f, cell(row, h)])) as Record<string, string | null>;
      if (!v.title) continue;
      const code = cell(row, 'Tender ID');
      let t: Row | undefined = code ? (await q('select * from tenders where code = $1 for update', [code], db))[0] : undefined;
      if (code && !t) { sum.skipped.push(`Row ${i}: ${code} does not exist.`); continue; }
      if (!t) {
        const m = await findMatch(db, { reference: v.reference, title: v.title, client: v.client, hashes: [] });
        if (m && !m.certain) { sum.skipped.push(`Row ${i}: may be the same as ${m.tender.code}. Add the Tender ID to link them.`); continue; }
        if (m) t = (await q('select * from tenders where id = $1 for update', [m.tender.id], db))[0];
        if (m && !t) { sum.skipped.push(`Row ${i}: this tender is already registered, and you may not open it.`); continue; }
      }
      if (!t) {
        t = (await q(`insert into tenders (title, source, created_by) values ($1,'Excel register',$2) returning *`, [v.title, user.id], db))[0];
        const { title, portfolio, ...rest } = v;
        const known = portfolios.find((p) => p.toLowerCase() === portfolio?.toLowerCase());
        await editFields(db, t, known ? { ...rest, portfolio: known } : rest, 'register');
        await audit(db, user, 'Tender registered', { tenderId: t.id, detail: { from: 'Excel register', row: i } });
        await enqueue(db, 'assess', t.id);
        sum.created++; continue;
      }
      // Only columns that the file really has are compared. An empty cell does not delete a value.
      const diff = Object.entries(EDIT).filter(([h, f]) => head.has(h.toLowerCase()) && v[f] && v[f] !== t![f]).map(([, f]) => f);
      if (!diff.length) { sum.unchanged++; continue; }
      if (Number(cell(row, 'Record version')) === t.version) {
        await editFields(db, t, Object.fromEntries(diff.map((f) => [f, v[f]])), 'register');
        await q('update tenders set version = version + 1, updated_at = now() where id = $1', [t.id], db);
        await audit(db, user, 'Details edited in Excel', { tenderId: t.id, detail: { fields: diff } });
        sum.updated++;
      } else {
        for (const f of diff) if (!(await q(`select 1 from changes where tender_id = $1 and field = $2 and new_value = $3 and status in ('conflict','rejected')`, [t.id, f, v[f]], db)).length)
          await q(`insert into changes (tender_id, field, old_value, new_value, origin, status) values ($1,$2,$3,$4,'register','conflict')`, [t.id, f, t[f], v[f]], db);
        sum.conflicts++;
      }
    }
    await audit(db, user, 'Excel register imported', { detail: sum });
  });
  return sum;
}
