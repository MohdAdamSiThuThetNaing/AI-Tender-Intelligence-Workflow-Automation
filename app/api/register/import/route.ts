import { api } from '@/lib/api';
import { badRequest } from '@/lib/errors';
import { importRegister } from '@/lib/register';
export const POST = api('register.sync', async ({ req, user }) => {
  const f = (await req.formData().catch(() => null))?.get('file');
  if (!(f instanceof File) || f.size > 10 * 1024 * 1024) throw badRequest('Choose an .xlsx file up to 10 MB.');
  return importRegister(user, Buffer.from(await f.arrayBuffer()));
});
