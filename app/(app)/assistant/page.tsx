import { AskAi } from '@/components/chat';
import { ASKABLE, type Askable } from '@/lib/agents/registry';
import { agentAi } from '@/lib/agents/run';
import { visibility } from '@/lib/auth';
import { q } from '@/lib/db';
import { requireUser } from '@/lib/session';
import { getSettings } from '@/lib/settings';
/** A link can choose the agent and the tender, but it can never ask a question by itself. */
export default async function Page({ searchParams }: { searchParams: Promise<{ agent?: string; tender?: string }> }) {
  const u = await requireUser(), s = await getSettings(), v = await visibility(u), x = await searchParams;
  const tenders = await q<{ id: string; code: string; title: string }>(`select t.id, t.code, t.title from tenders t where ${v.sql} order by t.created_at desc limit 300`, [v.param]);
  return <><h1>Ask AI</h1><AskAi key={`${x.agent ?? ''}${x.tender ?? ''}`} who={u.id} tenders={tenders} agents={ASKABLE.map((id) => ({ id, enabled: s.agents[id].enabled, isAi: agentAi(id, s).isAi }))} agent={ASKABLE.find((a) => a === x.agent) ?? ('assistant' satisfies Askable)} tender={tenders.find((t) => t.id === x.tender)?.id} /></>;
}
