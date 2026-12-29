import { z } from 'zod';
import { api } from '@/lib/api';
import { badRequest } from '@/lib/errors';
import { createIntake } from '@/lib/intake';
import { ext, LIMITS, MIME } from '@/lib/parse';
import { loadTender } from '@/lib/workflow';

/** Accepts files (field "files"). With "tenderId", the files are added to that tender. Reading happens in the background. */
export const POST = api('tender.create', async ({ req, user }) => {
  if (Number(req.headers.get('content-length') ?? 0) > LIMITS.file * 5) throw badRequest('The upload is too large.');
  const form = await req.formData().catch(() => { throw badRequest('No files were received.'); });
  const files = form.getAll('files').filter((f): f is File => f instanceof File);
  if (!files.length || files.length > 20) throw badRequest('Choose between 1 and 20 files.');
  for (const f of files) {
    if (!(ext(f.name) in MIME) || ext(f.name) === 'json') throw badRequest(`${f.name}: this file type is not supported. Use PDF, DOCX, XLSX, EML, ZIP or TXT.`);
    if (f.size > LIMITS.file) throw badRequest(`${f.name} is larger than 25 MB.`);
  }
  const tenderId = form.get('tenderId') ? z.uuid().parse(form.get('tenderId')) : undefined;
  if (tenderId) await loadTender(user, tenderId);
  // Files that are chosen together have no order. Tenders are read first, then their addenda.
  const late = (f: File) => /addend|amendment|corrigend|\badd[\s_-]*\d/i.test(f.name.replace(/_/g, ' '));
  files.sort((a, b) => Number(late(a)) - Number(late(b)) || (late(a) ? a.name.localeCompare(b.name, 'en', { numeric: true }) : 0));
  const ids = [];
  for (const f of files) ids.push(await createIntake({ filename: f.name, content: Buffer.from(await f.arrayBuffer()) }, user.id, tenderId));
  return Response.json({ ids }, { status: 202 });
});
