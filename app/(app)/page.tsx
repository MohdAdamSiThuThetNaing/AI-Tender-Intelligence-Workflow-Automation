import Link from 'next/link';
import { DateBlock } from '@/components/date';
import { AddTender, Inbox } from '@/components/today';
import { PagedList } from '@/components/pager';
import { AskBar, Hello } from '@/components/home';
import { Ribbon } from '@/components/ribbon';
import { Refresh, Working } from '@/components/working';
import { agentAi, isPaused } from '@/lib/agents/run';
import { can, visibility } from '@/lib/auth';
import { progress } from '@/lib/progress';
import { q, type Row } from '@/lib/db';
import { requireUser } from '@/lib/session';
import { getSettings } from '@/lib/settings';
import { fmtClosing } from '@/lib/text';
import { todayList } from '@/lib/today';
import { STAGES, type Stage } from '@/lib/workflow';

const left = (d: number | null) => (d === null ? 'No closing date' : d < 0 ? 'Closing date passed' : d < 1 ? 'Closes in less than a day' : `${Math.floor(d)} day${Math.floor(d) === 1 ? '' : 's'} left`);
const Item = ({ t }: { t: Row }) => <li className="item" data-tid={t.id}><DateBlock t={t as any} open={t.stage !== 'awaiting'} />
  <div className="stack" style={{ gap: 3 }}><Link className="name" href={`/tenders/${t.id}`}>{t.title}</Link><span className="soft">{t.client ?? 'Client not stated'}</span><span>{t.what}</span><Trip stage={t.stage} /></div>
  <div className="end"><span className="small soft">{t.stage === 'awaiting' ? 'Submitted' : left(t.days)}</span></div></li>;

const FLOW: Stage[] = ['identified', 'pursuit', 'administration', 'go_no_go', 'proposal', 'submission', 'awaiting'];
const Trip = ({ stage }: { stage: Stage }) => { const n = FLOW.indexOf(stage); return <div className="trip">{FLOW.map((s, i) => <i key={s} aria-hidden="true" className={i < n ? 'past' : i === n ? 'now' : ''} />)}<span>{STAGES[stage]}</span></div>; };

const row = (t: Row) => ({ key: t.id, flag: t.days !== null && t.days < 7 && t.stage !== 'awaiting', label: t.closing_at ? new Intl.DateTimeFormat('en-AU', { timeZone: t.timezone || 'UTC', day: 'numeric', month: 'short' }).format(t.closing_at) : 'no date', node: <Item key={t.id} t={t} /> });

export default async function Page() {
  const u = await requireUser();
  const add = await can(u, 'tender.create');
  const { mine, others, soon } = await todayList(u);
  const v = await visibility(u);
  // Results that point to a tender this user may not see are left out.
  const inbox = add ? await q(`select id, filename, status, category, reason, provider, result, error, created_at, updated_at from intakes i
    where (status in ('queued','processing','needs_review','failed') or (status = 'done' and updated_at > now() - interval '1 day'))
    and not exists (select 1 from jsonb_array_elements(i.result) r join tenders t on t.id = (r->>'tenderId')::uuid where (${v.sql}) is not true)
    order by (status in ('needs_review','failed')) desc, created_at desc limit 12`, [v.param]) : [];
  const tenders = add ? await q(`select t.id, t.code, t.title from tenders t where ${v.sql} order by created_at desc limit 300`, [v.param]) : [];
  const work = await progress(inbox), first = !(await isPaused('analyst')) && [...mine, ...others].some((t) => t.stage === 'identified');
  const files = inbox.filter((i) => ['needs_review', 'failed'].includes(i.status)).length;
  const count = [mine.length && `${mine.length} tender${mine.length === 1 ? '' : 's'}`, files && `${files} file${files === 1 ? '' : 's'}`].filter(Boolean).join(' and ');
  const pins = [...mine, ...others].filter((t) => t.days !== null && t.days >= 0 && t.days <= 60 && t.stage !== 'awaiting').sort((a, b) => a.days - b.days)
    .map((t) => ({ id: t.id, title: t.title, mine: t.mine, days: t.days, date: new Intl.DateTimeFormat('en-AU', { timeZone: t.timezone || 'UTC', day: 'numeric', month: 'short' }).format(t.closing_at) }));
  const span = Math.max(28, ...pins.map((p) => p.days)), ticks = Array.from({ length: Math.floor(span / 7) }, (_, i) => (i + 1) * 7).filter((d) => d < span);
  return <>
    <Hello name={u.name.split(' ')[0]} text={count ? `${count} need${mine.length + files === 1 ? 's' : ''} you today.` : 'You are up to date.'} />
    <AskBar isAi={agentAi('assistant', await getSettings()).isAi} />
    <Refresh on={first} />
    <Working items={work} />
    {pins.length > 0 && <Ribbon later={[...mine, ...others].filter((t) => t.days > 60 && t.stage !== 'awaiting').length} pins={pins} ticks={ticks} span={span} />}
    <div className="cols">
      <div className="stack" style={{ gap: 20 }}>
        {mine.length > 0 && <section className="card turn"><h2>Needs you</h2><PagedList size={6} noun="tenders that need you" rows={mine.map(row)} /></section>}
        {others.length > 0 && <section className="card"><h2>With other people</h2><PagedList size={6} noun="tenders with other people" rows={others.map(row)} /></section>}
        {!mine.length && !others.length && <section className="card"><p>There are no open tenders. {add ? 'Add a tender document or email to start.' : 'New tenders will appear here.'}</p></section>}
      </div>
      <div className="stack" style={{ gap: 20 }}>
        {add && <AddTender />}
        {add && <Inbox items={JSON.parse(JSON.stringify(inbox))} tenders={tenders as any} />}
        <section className="card"><h2>Closing within 14 days</h2>{soon.length ? <ul className="list">{soon.map((t) => <li key={t.id}><Link href={`/tenders/${t.id}`}>{t.title}</Link><div className="small soft">{fmtClosing(t as any)}</div></li>)}</ul> : <p className="soft">No tender closes soon.</p>}</section>
      </div>
    </div>
  </>;
}
