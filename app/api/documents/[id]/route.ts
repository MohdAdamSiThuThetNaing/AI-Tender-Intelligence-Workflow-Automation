import { api, file } from '@/lib/api';
import { audit } from '@/lib/audit';
import { one } from '@/lib/db';
import { notFound } from '@/lib/errors';
import { loadTender } from '@/lib/workflow';
export const GET = api(null, async ({ user, params }) => {
  const d = /^[0-9a-f-]{36}$/.test(params.id) ? await one('select * from documents where id = $1 and tender_id is not null', [params.id]) : null;
  if (!d) throw notFound('Document not found.');
  await loadTender(user, d.tender_id); // the same visibility rule as the tender itself
  await audit(undefined, user, 'Document downloaded', { tenderId: d.tender_id, documentId: d.id, detail: { file: d.filename } });
  return file(d.content, d.filename, d.mime);
});
