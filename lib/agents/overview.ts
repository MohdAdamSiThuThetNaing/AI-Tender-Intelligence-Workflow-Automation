import { can, visibility, type User } from '../auth';
import { defaultModel } from '../ai';
import { asSystem, q } from '../db';
import { getSettings } from '../settings';
import { AGENTS, AGENT_IDS } from './registry';
import { agentAi } from './run';

/** What each agent is doing now, and the latest work that this user may see. */
export async function agentsOverview(user: User) {
  const s = await getSettings(), v = await visibility(user);
  const [files, manage, edit] = [await can(user, 'tender.create'), await can(user, 'settings.manage'), await can(user, 'tender.edit')];
  const counts = await asSystem(() => q(`select agent, count(*) filter (where started_at > now() - interval '24 hours')::int as day, count(*) filter (where status = 'failed' and started_at > now() - interval '24 hours')::int as failed,
      count(*) filter (where status = 'running' and started_at > now() - interval '10 minutes')::int as running,
      (avg(extract(epoch from finished_at - started_at)) filter (where status = 'done' and started_at > now() - interval '7 days'))::float as seconds, max(started_at) as last,
      (array_agg(status order by started_at desc))[1] as last_status, coalesce(sum(tokens_in + tokens_out) filter (where started_at > now() - interval '24 hours'), 0)::int as tokens
    from agent_runs where not test group by agent`));
  const waiting = await q(`select type, count(*)::int as n from jobs where status = 'queued' group by type`);
  // Runs about a hidden tender are left out. File names belong to people who may add files, and questions to the person who asked.
  const runs = await q(`select r.id, r.agent, r.label, r.summary, r.error, r.provider, r.test, r.started_at, r.finished_at, r.tokens_in, r.tokens_out, u.name as person,
      case when r.status = 'running' and r.started_at < now() - interval '10 minutes' then 'failed' else r.status end as status,
      (select coalesce(json_agg(json_build_object('id', t.id, 'code', t.code)), '[]') from tenders t where t.id = any(r.tender_ids)) as tenders
    from agent_runs r left join users u on u.id = r.user_id
    where not exists (select 1 from tenders t where t.id = any(r.tender_ids) and (${v.sql}) is not true)
      and ($2 or r.agent <> 'watcher' or cardinality(r.tender_ids) > 0) and ($3 or r.agent <> 'assistant' or r.user_id = $1) and ($3 or not r.test)
    order by r.started_at desc limit 300`, [user.id, files, manage]);
  return {
    can: { files, manage, edit }, defaultModel: defaultModel(), runs,
    agents: AGENT_IDS.map((id) => {
      const c = counts.find((x) => x.agent === id), p = agentAi(id, s);
      return { id, enabled: s.agents[id].enabled, model: s.agents[id].model, provider: p.name, isAi: p.isAi, waiting: waiting.filter((w) => (AGENTS[id].jobs as readonly string[]).includes(w.type)).reduce((n, w) => n + w.n, 0),
        running: c?.running ?? 0, day: c?.day ?? 0, failed: c?.failed ?? 0, seconds: c?.seconds ?? null, last: c?.last ?? null, lastStatus: c?.last_status ?? null, tokens: c?.tokens ?? 0 };
    }),
  };
}
