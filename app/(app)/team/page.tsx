import { Team } from '@/components/team';
import { can } from '@/lib/auth';
import { requireUser } from '@/lib/session';
import { teamPage } from '@/lib/team';
export default async function Page() { const u = await requireUser(); return <Team initial={JSON.parse(JSON.stringify(await teamPage(u)))} canCheck={await can(u, 'tender.edit')} />; }
