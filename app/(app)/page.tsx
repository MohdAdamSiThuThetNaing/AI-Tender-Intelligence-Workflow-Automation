import Link from 'next/link';
import { AddTender, Inbox } from '@/components/today';
import { can, visibility } from '@/lib/auth';
import { q, type Row } from '@/lib/db';
import { requireUser } from '@/lib/session';
import { fmtClosing } from '@/lib/text';
import { todayList } from '@/lib/today';
import { STAGES, type Stage } from '@/lib/workflow';

const left = (d: number | null) => (d === null ? 'No closing date' : d < 0 ? 'Closing date passed' : d < 1 ? 'Closes in less than a day' : `${Math.floor(d)} day${Math.floor(d) === 1 ? '' : 's'} left`);
const Item = ({ t }: { t: Row }) => <li className="row between"><div className="stack" style={{ gap: 2, flex: '1 1 300px' }}><Link href={`/tenders/${t.id}`}><strong>{t.title}</strong></Link><span className="small soft">{t.code}, {t.client ?? 'client not stated'}</span><span>{t.what}</span></div>
  <div className="row"><span className={`tag ${t.stage !== 'awaiting' && t.days !== null && t.days < 7 ? 'bad' : ''}`}>{t.stage === 'awaiting' ? 'Submitted' : left(t.days)}</span><span className="tag info">{STAGES[t.stage as Stage]}</span></div></li>;

export default async function Page() {
  const u = await requireUser();
  const add = await can(u, 'tender.create');
  const { mine, others, soon } = await todayList(u);
  const v = await visibility(u);
  // Results that point to a tender this user may not see are left out.
  const inbox = add ? await q(`select id, filename, status, category, reason, provider, result, error, created_at from intakes i
    where (status in ('queued','processing','needs_review','failed') or (status = 'done' and updated_at > now() - interval '1 day'))
    and not exists (select 1 from jsonb_array_elements(i.result) r join tenders t on t.id = (r->>'tenderId')::uuid where not ${v.sql})
    order by (status in ('needs_review','failed')) desc, created_at desc limit 12`, [v.param]) : [];
  const tenders = add ? await q(`select t.id, t.code, t.title from tenders t where ${v.sql} order by created_at desc limit 300`, [v.param]) : [];
  const files = inbox.filter((i) => ['needs_review', 'failed'].includes(i.status)).length;
  const count = [mine.length && `${mine.length} tender${mine.length === 1 ? '' : 's'}`, files && `${files} file${files === 1 ? '' : 's'}`].filter(Boolean).join(' and ');
  return <>
    <h1>{count ? `${count} need${mine.length + files === 1 ? 's' : ''} your attention` : 'Nothing needs your attention'}</h1>
    <div className="cols">
      <div className="stack" style={{ gap: 24 }}>
        {mine.length > 0 && <section className="card" aria-label="Needs your attention"><ul className="list">{mine.map((t) => <Item key={t.id} t={t} />)}</ul></section>}
        {others.length > 0 && <section className="card"><h2>With other people</h2><ul className="list">{others.map((t) => <Item key={t.id} t={t} />)}</ul></section>}
        {!mine.length && !others.length && <section className="card"><p>There are no open tenders. {add ? 'Add a tender document or email to start.' : 'New tenders will appear here.'}</p></section>}
      </div>
      <div className="stack" style={{ gap: 24 }}>
        {add && <AddTender />}
        {add && <Inbox items={JSON.parse(JSON.stringify(inbox))} tenders={tenders as any} />}
        <section className="card"><h2>Closing within 14 days</h2>{soon.length ? <ul className="list">{soon.map((t) => <li key={t.id}><Link href={`/tenders/${t.id}`}>{t.title}</Link><div className="small soft">{fmtClosing(t as any)}</div></li>)}</ul> : <p className="soft">No tender closes soon.</p>}</section>
      </div>
    </div>
  </>;
}
