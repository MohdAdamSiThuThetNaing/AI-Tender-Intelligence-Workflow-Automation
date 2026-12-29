import { api, file } from '@/lib/api';
import { audit } from '@/lib/audit';
import { auditExcel } from '@/lib/auditlog';
/** The audit log as Excel, with the filters of the page. The export itself is written down too. */
export const GET = api('settings.manage', async ({ user, url }) => {
  const f = Object.fromEntries(['person', 'action', 'tender', 'from', 'to'].map((k) => [k, url.searchParams.get(k) ?? undefined])), x = await auditExcel(user, f);
  await audit(undefined, user, 'Audit log exported', { detail: { entries: x.count, ...f } });
  return file(x.content, 'Audit log.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
});
