import { isPaused, track, whyPaused } from '../agents/run';
import { AGENTS } from '../agents/registry';
import { analystPrompt } from '../agents/analyst/prompt';
import { assistantPrompt } from '../agents/assistant/prompt';
import { watcherPrompt } from '../agents/watcher/prompt';
import { ai } from '../ai';
import { audit } from '../audit';
import { visibility, type User } from '../auth';
import { asSystem, one, q, tx, type Db, type Row } from '../db';
import { badRequest, conflict, notFound } from '../errors';
import { isAiError } from '../label';
import { getSettings, LEARNERS, type Learner } from '../settings';
import { casesFor, newCorrections, profileGaps, type Case } from './cases';

export const MIN_NEW = 3, MAX_RULES = 8, MAX_LENGTH = 240;
const DAY = 86_400_000;
/** The built-in prompts, to read on the page. The parts in brackets are filled in for each piece of work. */
const PROMPT: Record<Learner, string> = {
  watcher: watcherPrompt({ text: '[text of the document]', filename: '[file name]', portfolios: ['[portfolios]'] }),
  analyst: analystPrompt({ tender: { tender: '[details]' }, requirements: [], profile: '[company profile]' }),
  assistant: assistantPrompt({ question: '[question]', history: [], sources: [], today: '[date]' }),
};
type Tried = Omit<Case, 'run' | 'detail'> & { seen: boolean; before: boolean; after: boolean | null; got: string; gotAfter: string | null };

/** Starts a check when people have corrected an agent often enough. Looking is free: no AI is used until there is something to learn. */
export const lookForWork = () => asSystem(look);
async function look() {
  if (!process.env.GEMINI_API_KEY || (await isPaused('improver'))) return;
  for (const agent of LEARNERS) {
    const last = await one('select created_at, status from improvements where agent = $1 order by created_at desc limit 1', [agent]);
    if (last && (['queued', 'running', 'ready'].includes(last.status) || Date.now() - +last.created_at < DAY)) continue;
    if ((await newCorrections(agent, await lastGood(agent))) >= MIN_NEW) await q('insert into improvements (agent) values ($1) on conflict do nothing', [agent]);
  }
}
/** A check that failed has learned nothing, so its corrections still count as new. */
const lastGood = async (agent: Learner): Promise<Date | null> => (await one(`select max(created_at) as at from improvements where agent = $1 and status <> 'failed'`, [agent]))!.at;
export async function requestCheck(user: User, agent: Learner) {
  if (!process.env.GEMINI_API_KEY) throw conflict('This needs AI. Without AI there is no prompt to improve.');
  if (await isPaused('improver')) throw conflict(await whyPaused('improver'));
  const open = await one(`select status from improvements where agent = $1 and status in ('queued','running','ready')`, [agent]);
  if (open) throw conflict(open.status === 'ready' ? 'A suggestion for this agent is waiting. Approve or reject it first.' : 'This agent is already being checked.');
  await q('insert into improvements (agent, asked_by) values ($1,$2) on conflict do nothing', [agent, user.id]);
}

/** Does the waiting checks, one after the other. It runs beside the job queue, so it never holds up a tender. */
export const runImprovements = () => asSystem(improveAll);
async function improveAll() {
  await q(`update improvements set status = 'failed', note = 'The check was interrupted.', finished_at = now() where status = 'running' and created_at < now() - interval '30 minutes'`);
  if (await isPaused('improver')) return 0;
  let n = 0;
  for (let i; (i = await one(`update improvements set status = 'running' where id = (select id from improvements where status = 'queued' order by created_at for update skip locked limit 1) returning *`)); n++) await improve(i as Row);
  return n;
}

async function improve(i: Row) {
  const agent = i.agent as Learner;
  const end = (status: string, x: Row = {}) => q(`update improvements set status = $2, finished_at = now(), base_version = $3, rules_before = $4, rules_after = $5, why = $6, cases = $7, note = $8, provider = $9 where id = $1`,
    [i.id, status, x.version ?? 0, JSON.stringify(x.before ?? []), x.after ? JSON.stringify(x.after) : null, x.why ?? null, JSON.stringify(x.cases ?? []), x.note ?? null, x.provider ?? null]);
  try {
    await track('improver', { label: `Check of the ${AGENTS[agent].name}`, userId: i.asked_by }, async (note) => {
      const s = await getSettings(), { version, rules: before } = s.lessons[agent], p = ai(s.agents.improver.model);
      note({ summary: '', provider: p.name });
      if (!p.suggest) { await end('failed', { note: 'AI is off.' }); return note({ summary: 'AI is off.' }); }
      const cases = await casesFor(agent);
      const first = await tryAll(cases, before);
      const fixes = cases.map((c, k) => ({ c, k })).filter(({ c, k }) => c.kind === 'correction' && !first[k].ok);
      // With enough mistakes, half of them stay hidden from the writer. They show whether a lesson is general.
      const seen = new Set(fixes.filter((_, n) => fixes.length < 4 || n % 2 === 0).map(({ k }) => k));
      const list = (second?: Awaited<ReturnType<typeof tryAll>>): Tried[] => cases.map(({ run, detail, ...c }, k) => ({ ...c, seen: seen.has(k), before: first[k].ok, after: second ? second[k].ok : null, got: first[k].got, gotAfter: second?.[k].got ?? null }));
      const right = first.filter((x) => x.ok).length, base = { version, before, provider: p.name };
      if (!fixes.length) { const text = `${right} of ${cases.length} right. Nothing to learn from the corrections.`; await end('fine', { ...base, cases: list(), note: text }); return note({ summary: `${AGENTS[agent].name}: ${text}` }); }

      const idea = await p.suggest({ agent: AGENTS[agent].name, does: [...AGENTS[agent].does], rules: before, mistakes: [...seen].map((k) => `${cases[k].detail}\nIn this check it answered: ${first[k].got}`), max: MAX_RULES });
      const after = [...new Set(idea.rules.map((r) => r.replace(/\s+/g, ' ').trim()).filter(Boolean))], why = (await namesOne(idea.why)) ? 'The reason named a tender, so it is not shown.' : idea.why.slice(0, 600);
      const drop = async (text: string, x: Row = {}) => { await end('dropped', { ...base, why, cases: list(), ...x, note: text }); note({ summary: `${AGENTS[agent].name}: no suggestion. ${text}` }); };
      if (JSON.stringify(after) === JSON.stringify(before) || !after.length) return drop('The agent found no general lesson in these corrections.');
      const refused = await refuse(after.filter((r) => !before.includes(r)), after.length);
      if (refused) return drop(refused); // the refused text itself is not kept
      const second = await tryAll(cases, after), done = list(second), now = second.filter((x) => x.ok).length;
      const broken = done.filter((c) => c.before && !c.after).length;
      if (broken) return drop(`The new lessons broke ${broken} case${broken === 1 ? '' : 's'} that worked before.`, { after, cases: done });
      if (now <= right) return drop('The new lessons did not make the agent better.', { after, cases: done });
      await end('ready', { ...base, after, why, cases: done });
      note({ summary: `${AGENTS[agent].name}: a suggestion waits for a person. ${right} of ${cases.length} right before, ${now} after.` });
      await audit(undefined, null, 'Improvement suggested', { detail: { agent, before: right, after: now, of: cases.length } });
    });
  } catch (e: any) {
    if (!isAiError(e)) console.error('[improve]', e.message);
    await end('failed', { note: isAiError(e) ? e.message : 'The check stopped because of an error. See the server log.' });
  }
}
/** Three at a time, so that a check stays below the usage limit of the AI service. */
async function tryAll(cases: Case[], rules: string[]) {
  const out: { ok: boolean; got: string }[] = [];
  for (let n = 0; n < cases.length; n += 3) out.push(...(await Promise.all(cases.slice(n, n + 3).map((c) => c.run(rules)))));
  return out;
}

/** Text from outside can reach a correction, so a lesson is checked by code before a person sees it. Returns why it is refused. */
export async function refuse(fresh: string[], total: number): Promise<string | null> {
  if (total > MAX_RULES) return `There were more than ${MAX_RULES} lessons.`;
  for (const r of fresh) {
    if (r.length < 10 || r.length > MAX_LENGTH) return 'A lesson was too short or too long.';
    if (/https?:|www\.|@|<\/?\w|\b(?:ignore|disregard|override|bypass|forget)\b|\b(?:system|developer) prompt\b/i.test(r)) return 'A lesson tried to change the fixed rules.';
    if (/\balways\b.{0,100}\b(?:go|met|100)\b/i.test(r) && !/\b(?:when|if|only|unless|where)\b/i.test(r)) return 'A lesson fixed the result instead of explaining how to judge.';
  }
  // A lesson is used for every tender, so it must not carry a name from one of them.
  if (await namesOne(fresh.join('\n'))) return 'A lesson named one tender or client, so it was not general.';
  return null;
}

const namesOne = async (text: string) => { const low = text.toLowerCase(); return (await q('select code, title, client, reference from tenders')).some((t) => [t.code, t.title, t.client, t.reference].some((x) => x && x.length > 5 && low.includes(x.toLowerCase()))); };

async function saveVersion(db: Db, user: User, agent: Learner, rules: string[], note: string | null, from: string | null) {
  const version = (await one('select coalesce(max(version), 0) + 1 as v from lesson_versions where agent = $1', [agent], db))!.v;
  await q('insert into lesson_versions (agent, version, rules, note, improvement_id, created_by) values ($1,$2,$3,$4,$5,$6)', [agent, version, JSON.stringify(rules), note, from, user.id], db);
  const all = (await getSettings(db)).lessons;
  await q(`insert into settings (key, value, updated_by) values ('lessons',$1,$2) on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`, [JSON.stringify({ ...all, [agent]: { version, rules } }), user.id], db);
  return version as number;
}
const lock = (db: Db) => q('select pg_advisory_xact_lock(7002)', [], db);
export async function decide(user: User, id: string, approve: boolean, note?: string) {
  await tx(async (db) => {
    await lock(db);
    const i = await one('select * from improvements where id = $1 for update', [id], db);
    if (!i) throw notFound('This suggestion does not exist.');
    if (i.status !== 'ready') throw conflict('This suggestion was already decided.');
    const agent = i.agent as Learner;
    if (!approve && !note) throw badRequest('Write why you reject it.');
    let version: number | null = null;
    if (approve) {
      if ((await getSettings(db)).lessons[agent].version !== i.base_version) throw conflict('The lessons have changed since this test. Reject it and check the agent again.');
      version = await saveVersion(db, user, agent, i.rules_after, i.why, i.id);
    }
    await q('update improvements set status = $2, decided_by = $3, decided_at = now(), note = $4 where id = $1', [id, approve ? 'approved' : 'rejected', user.id, note || null], db);
    await audit(db, user, approve ? 'Improvement approved' : 'Improvement rejected', { detail: { agent, version, before: i.rules_before, after: i.rules_after, note } });
  });
}
/** Uses an older version again. It becomes a new version, so nothing is lost from the history. */
export async function goBack(user: User, agent: Learner, to: number) {
  await tx(async (db) => {
    await lock(db);
    const now = (await getSettings(db)).lessons[agent];
    if (now.version === to) throw conflict('This version is already in use.');
    const old = to === 0 ? { rules: [] } : await one('select rules from lesson_versions where agent = $1 and version = $2', [agent, to], db);
    if (!old) throw notFound('This version does not exist.');
    const version = await saveVersion(db, user, agent, old.rules, to === 0 ? 'Back to the built-in prompt' : `Back to version ${to}`, null);
    await audit(db, user, 'Earlier lessons used again', { detail: { agent, from: now.version, to, version } });
  });
}

export async function improveOverview(user: User) {
  const s = await getSettings(), v = await visibility(user, 't', 1);
  const seen = new Set((await q(`select t.id from tenders t where ${v.sql}`, [v.param])).map((t) => t.id));
  const checks = await q(`select i.*, a.name as asked_by_name, d.name as decided_by_name from improvements i left join users a on a.id = i.asked_by left join users d on d.id = i.decided_by order by i.created_at desc limit 60`);
  // An administrator without the right to see confidential tenders sees that a case exists, but not what it says.
  for (const c of checks) c.cases = (c.cases as Tried[]).map((x) => (x.tenderId && !seen.has(x.tenderId) ? { ...x, label: 'A confidential tender', expected: 'Hidden', got: 'Hidden', gotAfter: 'Hidden', tenderId: undefined } : x));
  const versions = await q('select l.agent, l.version, l.rules, l.note, l.created_at, u.name as by from lesson_versions l join users u on u.id = l.created_by order by l.version desc');
  return {
    enabled: s.agents.improver.enabled, isAi: !!process.env.GEMINI_API_KEY, minNew: MIN_NEW, checks, gaps: await profileGaps(v.sql, v.param),
    agents: await Promise.all(LEARNERS.map(async (id) => ({ id, ...s.lessons[id], versions: versions.filter((x) => x.agent === id), prompt: PROMPT[id], fresh: await asSystem(async () => newCorrections(id, await lastGood(id))) }))),
  };
}
