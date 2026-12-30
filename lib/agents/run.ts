import { ai } from '../ai';
import { usage } from '../ai/usage';
import { overBudget } from '../budget';
import { asSystem, one, q, type Db } from '../db';
import { getSettings, type Settings } from '../settings';
import { AGENTS, AGENT_IDS, type AgentId } from './registry';

/** The model of one agent. Without a Gemini key all agents use the fixed rules. */
export const agentAi = (agent: AgentId, s: Settings) => ai(s.agents[agent].model, agent === 'improver' ? [] : s.lessons[agent].rules);
/** Paused by an administrator, or because the monthly AI budget is used up. */
export const isPaused = async (agent: AgentId, db?: Db) => !(await getSettings(db)).agents[agent].enabled || (await overBudget(db));
export const whyPaused = async (agent: AgentId) => ((await overBudget()) ? 'The AI budget for this month is used up. An administrator can raise it under System health.' : `The ${AGENTS[agent].name} is paused. An administrator can turn it on under Agents.`);
/** Work of a paused agent stays in the queue until the agent is turned on again. */
export async function pausedJobs() { const s = await getSettings(), over = await overBudget(); return AGENT_IDS.filter((a) => over || !s.agents[a].enabled).flatMap((a) => AGENTS[a].jobs as readonly string[]); }

type About = { label: string; tenderIds?: string[]; userId?: string | null; test?: boolean };
type Note = { summary: string; tenderIds?: string[]; provider?: string };
/** Runs one piece of work and writes down what the agent did, how long it took, and why it failed. */
export async function track<T>(agent: AgentId, about: About, work: (note: (n: Note) => void) => Promise<T>): Promise<T> {
  // The log of the agents is written for everybody. Who may read an entry is checked when it is read.
  const { id } = (await asSystem(() => one('insert into agent_runs (agent, label, tender_ids, user_id, test) values ($1,$2,$3,$4,$5) returning id', [agent, about.label.slice(0, 300), about.tenderIds ?? [], about.userId ?? null, !!about.test])))!;
  const used = { in: 0, out: 0 };
  let n: Note = { summary: '' };
  const end = (status: string, error: string | null) => asSystem(() => q(`update agent_runs set status = $2, error = $3, summary = $4, provider = $5, tender_ids = $6, tokens_in = $7, tokens_out = $8, finished_at = clock_timestamp() where id = $1`,
    [id, status, error, n.summary || null, n.provider ?? null, n.tenderIds ?? about.tenderIds ?? [], used.in, used.out])).catch((e) => console.error('[agents]', e.message));
  try { const r = await usage.run(used, () => work((x) => { n = { ...n, ...x }; })); await end('done', null); return r; }
  catch (e: any) { await end('failed', String(e?.message ?? e).slice(0, 500)); throw e; }
}
