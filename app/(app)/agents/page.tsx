import { AgentsView } from '@/components/agents';
import { agentsOverview } from '@/lib/agents/overview';
import { visibility } from '@/lib/auth';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/session';
export default async function Page() {
  const u = await requireUser(), v = await visibility(u);
  const tenders = await q(`select t.id, t.code, t.title from tenders t where ${v.sql} and t.stage not in ('won','lost','withdrawn','declined') order by t.created_at desc limit 300`, [v.param]);
  return <AgentsView initial={JSON.parse(JSON.stringify(await agentsOverview(u)))} tenders={tenders as any} />;
}
