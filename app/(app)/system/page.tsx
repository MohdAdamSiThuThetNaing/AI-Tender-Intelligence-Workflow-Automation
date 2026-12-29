import { SystemView } from '@/components/system';
import { can } from '@/lib/auth';
import { requireUser } from '@/lib/session';
import { systemPage } from '@/lib/system';
export default async function Page() {
  const u = await requireUser();
  if (!(await can(u, 'settings.manage'))) return <><h1>System health</h1><p className="note warn">Your role cannot open this page.</p></>;
  return <SystemView initial={JSON.parse(JSON.stringify(await systemPage(u)))} />;
}
