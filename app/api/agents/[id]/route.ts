import { z } from 'zod';
import { AGENTS, AGENT_IDS, type AgentId } from '@/lib/agents/registry';
import { testAgent } from '@/lib/agents/test';
import { api, body } from '@/lib/api';
import { audit } from '@/lib/audit';
import { q, tx } from '@/lib/db';
import { AppError, notFound } from '@/lib/errors';
import { isAiError, plain } from '@/lib/label';
import { getSettings, SCHEMAS } from '@/lib/settings';

const Input = z.discriminatedUnion('action', [z.object({ action: z.literal('switch'), enabled: z.boolean() }), z.object({ action: z.literal('model'), model: z.string() }), z.object({ action: z.literal('test') })]);
/** Turns an agent on or off, chooses its model, or tests it on an invented example. */
export const POST = api('settings.manage', async ({ req, user, params }) => {
  const id = params.id as AgentId;
  if (!AGENT_IDS.includes(id)) throw notFound('This agent does not exist.');
  const a = await body(req, Input);
  if (a.action === 'test') {
    try { return { result: await testAgent(id, user) }; } catch (e: any) { if (isAiError(e)) throw new AppError(503, plain(e.message), 'ai_unavailable'); throw e; }
  }
  await tx(async (db) => {
    await q('select pg_advisory_xact_lock(7002)', [], db); // two administrators must not undo each other's change
    const all = (await getSettings(db)).agents;
    const next = SCHEMAS.agents.parse({ ...all, [id]: { ...all[id], ...(a.action === 'switch' ? { enabled: a.enabled } : { model: a.model }) } });
    await q(`insert into settings (key, value, updated_by) values ('agents',$1,$2) on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`, [JSON.stringify(next), user.id], db);
    await audit(db, user, a.action === 'switch' ? `${AGENTS[id].name} ${a.enabled ? 'turned on' : 'paused'}` : `${AGENTS[id].name} model changed`, { detail: { before: all[id], after: next[id] } });
  });
});
