import { EvalsView } from '@/components/evals';
import { can } from '@/lib/auth';
import { improveOverview } from '@/lib/improve';
import { requireUser } from '@/lib/session';
export default async function Page() {
  const u = await requireUser();
  if (!(await can(u, 'settings.manage'))) return <><h1>Evals and prompts</h1><p className="note warn">Your role cannot open this page.</p></>;
  return <EvalsView initial={JSON.parse(JSON.stringify(await improveOverview(u)))} />;
}
