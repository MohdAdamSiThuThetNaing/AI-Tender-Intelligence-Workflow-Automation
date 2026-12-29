import { visibility, type User } from './auth';
import { one, q, type Row } from './db';
import { fromLocal } from './plan';
import { getSettings } from './settings';

export type AuditFilter = { person?: string; action?: string; tender?: string; from?: string; to?: string };
/** Entries about a tender that this person may not see are left out. */
async function where(user: User, f: AuditFilter) {
  const v = await visibility(user), p: unknown[] = [v.param], w = [`(a.tender_id is null or ${v.sql})`], tz = (await getSettings()).general.defaultTimezone;
  const add = (sql: string, x: unknown) => { p.push(x); w.push(sql.replace('?', `$${p.length}`)); };
  if (f.person) add('a.actor = ?', f.person);
  if (f.action) add('a.action = ?', f.action);
  if (f.tender?.trim()) { const like = `%${f.tender.trim().replace(/[%_\\]/g, '\\$&')}%`; p.push(like); w.push(`(t.code ilike $${p.length} or t.title ilike $${p.length})`); }
  const day = /^\d{4}-\d\d-\d\d$/;
  if (f.from && day.test(f.from) && !isNaN(Date.parse(f.from))) add('a.at >= ?', fromLocal(f.from, tz));
  if (f.to && day.test(f.to) && !isNaN(Date.parse(f.to))) add('a.at < ?', fromLocal(new Date(Date.parse(f.to) + 86_400_000).toISOString().slice(0, 10), tz));
  return { sql: `from audit_log a left join tenders t on t.id = a.tender_id where ${w.join(' and ')}`, p };
}
export async function auditPage(user: User, f: AuditFilter, page: number, size = 25) {
  const { sql, p } = await where(user, f), total = (await one(`select count(*)::int as n ${sql}`, p))!.n as number, count = Math.max(1, Math.ceil(total / size)), at = Math.min(Math.max(page, 1), count) - 1;
  const rows = await q(`select a.id, a.at, a.actor, a.action, a.detail, a.tender_id, t.code, t.title ${sql} order by a.id desc limit ${size} offset ${at * size}`, p);
  const [people, actions] = [await q('select distinct actor as x from audit_log order by 1'), await q('select distinct action as x from audit_log order by 1')];
  return { rows, total, count, at, size, people: people.map((r) => r.x as string), actions: actions.map((r) => r.x as string) };
}
export const detailText = (d: Row) => Object.entries(d ?? {}).filter(([, v]) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join('\n');
const safe = (v: string | null) => (v && /^[=+\-@\t]/.test(v) ? `'${v}` : v);
export const EXPORT_MAX = 20_000;
export async function auditExcel(user: User, f: AuditFilter) {
  const { sql, p } = await where(user, f), rows = await q(`select a.at, a.actor, a.action, a.detail, t.code, t.title ${sql} order by a.id desc limit ${EXPORT_MAX}`, p);
  const Excel = (await import('exceljs')).default, wb = new Excel.Workbook(), ws = wb.addWorksheet('Audit log', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [['Time (UTC)', 20], ['Person', 24], ['Action', 32], ['Tender', 12], ['Title', 44], ['Details', 90]].map(([header, width]) => ({ header: header as string, width: width as number }));
  for (const r of rows) ws.addRow([r.at.toISOString().slice(0, 19).replace('T', ' '), safe(r.actor), safe(r.action), r.code, safe(r.title), safe(detailText(r.detail).slice(0, 30_000))]);
  ws.getRow(1).font = { bold: true }; ws.autoFilter = { from: 'A1', to: 'F1' };
  return { count: rows.length, content: Buffer.from(await wb.xlsx.writeBuffer()) };
}
