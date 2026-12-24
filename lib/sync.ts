import { audit } from './audit';
import { one, q, type Row } from './db';
import { sharepoint } from './sharepoint';
import { getSettings, type Settings } from './settings';

const clean = (s: string) => s.replace(/["*:<>?/\\|#%~\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '');
export const folderName = (t: Row, s: Settings) =>
  clean(s.folders.nameTemplate.replace(/\{(code|client|title|reference)\}/g, (_, k) => t[k] ?? 'Unknown')).slice(0, 120).trim();

export function targetPath(t: Row, s: Settings) {
  const f = s.folders;
  const parent = ({ won: f.won, lost: f.lost, withdrawn: f.withdrawn, declined: f.declined, proposal: f.active, submission: f.active, awaiting: f.active } as Record<string, string>)[t.stage] ?? f.goNoGo;
  return `${f.library}/${parent}/${t.folder_name}`;
}
const SUB: Record<string, string> = { original: 'Original Documents', addendum: 'Addenda', correspondence: 'Original Documents', assessment: 'Assessment', approval: 'Approvals', working: 'Working Documents', compliance: 'Compliance', submission: 'Submission', handover: 'Submission' };

/**
 * Makes the document library match the database: right folder, right place, all documents present.
 * It only does what is still missing, so it can stop at any point and be run again.
 */
export async function syncTender(tenderId: string) {
  const s = await getSettings();
  const sp = sharepoint(s);
  const t = await one('select * from tenders where id = $1', [tenderId]);
  if (!t?.folder_name) return;
  try {
    const path = targetPath(t, s);
    if (t.folder_path && t.folder_path !== path) {
      const r = await sp.move(t.folder_path, path);
      if (r === 'moved') await audit(undefined, null, 'Folder moved', { tenderId, detail: { from: t.folder_path, to: path } });
    } else if ((await sp.ensureFolder(path)) === 'created') await audit(undefined, null, 'Folder created', { tenderId, detail: { path } });
    await q('update tenders set folder_path = $2 where id = $1', [tenderId, path]);

    const active = [s.folders.active, s.folders.won, s.folders.lost, s.folders.withdrawn].some((p) => path.startsWith(`${s.folders.library}/${p}/`)) && !['declined'].includes(t.stage);
    for (const sub of active ? s.folders.activeSubfolders : s.folders.reviewSubfolders) await sp.ensureFolder(`${path}/${sub}`);

    for (const d of await q(`select id, filename, kind, version, sha256, content from documents where tender_id = $1 and sp_status <> 'synced' order by filename, version`, [tenderId])) {
      const r = await sp.upload(`${path}/${SUB[d.kind]}/${clean(d.filename)}`, d.content, { tender: t.code, documentId: d.id, version: String(d.version), sha256: d.sha256, kind: d.kind });
      // The path is stored relative to the tender folder, so it stays right when the folder moves.
      await q(`update documents set sp_status = 'synced', sp_path = $2 where id = $1`, [d.id, r.path.slice(path.length + 1)]);
      await audit(undefined, null, r.result === 'unchanged' ? 'Document already in folder' : 'Document uploaded to folder', { tenderId, documentId: d.id, detail: { file: d.filename, version: d.version, result: r.result } });
    }
    await q(`update tenders set sync_status = case when exists (select 1 from documents where tender_id = $1 and sp_status <> 'synced') then 'pending' else 'synced' end where id = $1`, [tenderId]);
  } catch (e: any) {
    await q(`update tenders set sync_status = 'failed' where id = $1`, [tenderId]);
    await audit(undefined, null, 'Folder sync failed', { tenderId, detail: { error: e.message } });
    throw e;
  }
}
