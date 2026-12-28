import { SettingsForm } from '@/components/settings';
import { can } from '@/lib/auth';
import { q } from '@/lib/db';
import { plain } from '@/lib/label';
import { requireUser } from '@/lib/session';
import { CRITERIA, getSettings, PERMISSIONS, ROLES, ROLE_LABEL } from '@/lib/settings';
export default async function Page() {
  const u = await requireUser();
  if (!(await can(u, 'settings.manage'))) return <><h1>Settings</h1><p className="note warn">Your role cannot open this page.</p></>;
  const failed = await q(`select type, last_error, created_at from jobs where status = 'failed' order by id desc limit 10`);
  return <><h1>Settings</h1><SettingsForm initial={await getSettings()} meta={{ CRITERIA, PERMISSIONS, ROLES: ROLES.map((r) => [r, ROLE_LABEL[r]] as [string, string]) }} />
    <section className="card"><h2>Failed background work</h2>{failed.length ? <ul className="list">{failed.map((f, i) => <li key={i}>{f.type}: {plain(f.last_error)} <span className="soft small">{f.created_at.toISOString().slice(0, 16).replace('T', ' ')} UTC</span></li>)}</ul> : <p className="soft">Nothing has failed.</p>}</section></>;
}
