import { UsersView } from '@/components/users';
import { can } from '@/lib/auth';
import { requireUser } from '@/lib/session';
import { getSettings, ROLE_LABEL, ROLES } from '@/lib/settings';
import { userList } from '@/lib/users';
export default async function Page() {
  const u = await requireUser();
  if (!(await can(u, 'settings.manage'))) return <><h1>Users</h1><p className="note warn">Your role cannot open this page.</p></>;
  return <UsersView me={u.id} initial={JSON.parse(JSON.stringify(await userList()))} roles={ROLES.map((r) => [r, ROLE_LABEL[r]])} portfolios={(await getSettings()).profile.portfolios} />;
}
