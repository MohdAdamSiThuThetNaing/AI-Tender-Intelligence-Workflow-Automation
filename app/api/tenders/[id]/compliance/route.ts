import { api, file } from '@/lib/api';
import { q } from '@/lib/db';
import { MIME } from '@/lib/parse';
import { loadTender } from '@/lib/workflow';
export const GET = api(null, async ({ user, params }) => {
  const t = await loadTender(user, params.id);
  const Excel = (await import('exceljs')).default;
  const wb = new Excel.Workbook(), ws = wb.addWorksheet('Compliance matrix', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [['No', 6], ['Requirement', 60], ['Mandatory', 12], ['Status', 12], ['Our response', 60], ['Owner', 20], ['Source', 35], ['Page', 8]].map(([header, width]) => ({ header, width }) as any);
  const rows = await q('select r.*, u.name as owner, d.filename from requirements r left join users u on u.id = r.owner_id left join documents d on d.id = r.document_id where r.tender_id = $1 and r.replaced_at is null order by mandatory desc, r.created_at', [t.id]);
  rows.forEach((r, i) => ws.addRow([i + 1, r.text, r.mandatory ? 'Yes' : 'No', { met: 'Met', not_met: 'Not met', unknown: 'To check' }[r.status as 'met'], r.response, r.owner, r.filename, r.page]));
  ws.getRow(1).font = { bold: true };
  ws.eachRow((r) => { r.alignment = { wrapText: true, vertical: 'top' }; });
  return file(Buffer.from(await wb.xlsx.writeBuffer()), `${t.code} compliance matrix.xlsx`, MIME.xlsx);
});
