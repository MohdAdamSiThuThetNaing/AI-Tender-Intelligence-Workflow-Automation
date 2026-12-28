import { Frame } from '@/components/ui';
import { can } from '@/lib/auth';
import { requireUser } from '@/lib/session';
import { ROLE_LABEL } from '@/lib/settings';
export const dynamic = 'force-dynamic';
export default async function Layout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  return <Frame name={u.name} role={ROLE_LABEL[u.role]} admin={await can(u, 'settings.manage')} inbox={await can(u, 'tender.create')}>{children}</Frame>;
}
