import { MailInbox } from '@/components/inbox';
import { can, visibility } from '@/lib/auth';
import { q } from '@/lib/db';
import { inbox } from '@/lib/mail/inbox';
import { requireUser } from '@/lib/session';
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const u = await requireUser();
  if (!(await can(u, 'tender.create'))) return <><h1>Inbox</h1><p className="note warn">Your role cannot open this page.</p></>;
  const v = await visibility(u);
  const tenders = await q(`select t.id, t.code, t.title from tenders t where ${v.sql} order by created_at desc limit 300`, [v.param]);
  return <MailInbox initial={JSON.parse(JSON.stringify(await inbox(u)))} tenders={tenders as any} first={(await searchParams).mail} />;
}
