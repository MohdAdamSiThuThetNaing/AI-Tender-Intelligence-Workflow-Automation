import { api } from '@/lib/api';
import { q } from '@/lib/db';
import { AppError } from '@/lib/errors';
import { getSettings } from '@/lib/settings';
import { sharepoint } from '@/lib/sharepoint';
import type { SharePointProvider } from '@/lib/sharepoint/types';
import { loadTender } from '@/lib/workflow';

export type Node = { name: string; folder: boolean; size: number; modifiedAt: string; documentId?: string; children?: Node[] };

/** What is in the tender folder now. It reads the document library itself, not the database. */
export const GET = api(null, async ({ user, params }) => {
  const t = await loadTender(user, params.id);
  const sp: SharePointProvider = sharepoint(await getSettings());
  if (!t.folder_path) return { path: null, provider: sp.name, items: [] };
  // sp_path is relative to the tender folder. The newest version of a document wins.
  const ids = new Map((await q('select id, sp_path from documents where tender_id = $1 and sp_path is not null order by version', [t.id])).map((d) => [d.sp_path as string, d.id as string]));
  const read = async (path: string): Promise<Node[]> => Promise.all((await sp.list(path))
    .sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, 'en', { numeric: true }))
    .map(async (e) => ({ name: e.name, folder: e.folder, size: e.size, modifiedAt: e.modifiedAt, documentId: ids.get(e.path.slice(t.folder_path.length + 1)), children: e.folder ? await read(e.path) : undefined })));
  try { return { path: t.folder_path as string, provider: sp.name, items: await read(t.folder_path) }; }
  catch (e) { throw new AppError(503, `The folder could not be read. ${(e as Error).message}`, 'library_unavailable'); }
});
