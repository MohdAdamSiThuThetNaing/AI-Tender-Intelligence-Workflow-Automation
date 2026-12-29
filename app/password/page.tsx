import { PasswordForm } from '@/components/password';
import { requireUser } from '@/lib/session';
import { MIN_PASSWORD } from '@/lib/users';
export default async function Page() {
  const u = await requireUser(true);
  return <div className="alone"><main className="card"><h1>Choose your password</h1><p className="soft">{u.mustChange ? 'An administrator made your first password. Choose your own to go on.' : 'You stay signed in here. All other devices are signed out.'}</p><PasswordForm min={MIN_PASSWORD} first={!!u.mustChange} email={u.email} /></main></div>;
}
