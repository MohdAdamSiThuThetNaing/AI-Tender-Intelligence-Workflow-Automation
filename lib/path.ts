import { score, type Req } from './assess';
import type { User } from './auth';
import { one, q, type Row } from './db';
import { getSettings, type Criterion, type Settings } from './settings';
import { daysLeft } from './text';
import { loadTender } from './workflow';

export type Step = { id: string; kind: 'requirement' | 'criterion'; title: string; how: string; from: string; to: string };
const CAP = 90; // nobody can plan for a perfect judgement
const HOW: Partial<Record<Criterion, string>> = {
  services: 'Show how the work matches a service we offer, or add a partner for the part we do not offer.',
  experience: 'Name a comparable past project, or bid with a partner who has one.',
  personnel: 'Name the people for the key roles, or bring in a specialist.',
  resources: 'Show who is free in this period.',
  effort: 'Reuse earlier proposal text, or agree on a smaller bid team.',
  commercial: 'Find out the budget, or show why the work is worth the price.',
  complexity: 'Split the work into stages, or give the hardest part to a specialist.',
  contract_risk: 'Ask the client to change the terms that worry us, or have them checked by a lawyer.',
};

/**
 * The smallest set of changes that would turn the advice into Go. It uses the same scoring rules as the assessment and no AI.
 * First every mandatory requirement, because Go is impossible without them. Then the criteria that bring the most points.
 */
export function pathToGo(a: Row, t: Row, reqs: (Req & { category?: string | null })[], s: Settings) {
  const judged = (a.criteria as Row[]).filter((c) => c.by === 'provider').map((c) => ({ key: c.key as Criterion, score: c.score as number | null, reason: c.reason as string, evidence: null }));
  const calc = (steps: Step[]) => {
    const on = new Map(steps.map((x) => [x.id, x]));
    return score({ criteria: judged.map((c) => (on.has(`c:${c.key}`) ? { ...c, score: Number(on.get(`c:${c.key}`)!.to) } : c)), requirements: [], risks: [], gaps: [], actions: [], summary: '' } as any, t, reqs.map((r) => (on.has(`r:${r.id}`) ? { ...r, status: 'met' as const } : r)), s);
  };
  const now = calc([]), brief = (r: ReturnType<typeof score>) => ({ score: r.score, advice: r.recommendation });
  const days = daysLeft(t.closing_at);
  if (now.recommendation === 'Go') return { state: 'go' as const, now: brief(now), then: brief(now), steps: [] as Step[], calc };
  if (days !== null && days < 0) return { state: 'late' as const, now: brief(now), then: brief(now), steps: [] as Step[], calc };
  const steps: Step[] = reqs.filter((r) => r.mandatory && r.status !== 'met').map((r) => ({ id: `r:${r.id}`, kind: 'requirement', title: r.text, from: r.status === 'not_met' ? 'Not met' : 'To check', to: 'Met',
    how: r.category === 'document' ? 'Somebody has to prepare this document. Then record it under Requirements.' : r.status === 'not_met' ? 'We do not meet this. Only a partner, a subcontractor or a new certificate can cover it.' : 'Nobody has confirmed this yet. Check it, and record the answer under Requirements.' }));
  let then = calc(steps);
  for (let n = 0; n < judged.length && then.recommendation !== 'Go' && reqs.some((r) => r.mandatory); n++) {
    const used = then.criteria.filter((c) => c.score !== null && c.weight > 0), w = used.reduce((x, c) => x + c.weight, 0), all = then.criteria.reduce((x, c) => x + c.weight, 0);
    const free = then.criteria.filter((c) => c.by === 'provider' && c.weight > 0 && judged.some((j) => j.key === c.key) && !steps.some((x) => x.id === `c:${c.key}`));
    const short = w < all * 0.6; // too few criteria are judged for any clear advice
    const pick = free.filter((c) => (short ? c.score === null : c.score !== null && c.score < CAP)).sort((x, y) => (short ? y.weight - x.weight : y.weight * (CAP - y.score!) - x.weight * (CAP - x.score!)))[0] ?? free.find((c) => c.score === null);
    if (!pick) break;
    const need = pick.score === null ? s.scoring.goAt : pick.score + ((s.scoring.goAt - (then.score ?? 0)) * w) / pick.weight;
    const to = Math.min(Math.max(CAP, pick.score ?? 0), Math.max(Math.ceil(need / 5) * 5, Math.ceil(((pick.score ?? 0) + 1) / 5) * 5));
    steps.push({ id: `c:${pick.key}`, kind: 'criterion', title: pick.label, from: pick.score === null ? 'Not judged' : String(pick.score), to: String(to), how: HOW[pick.key] ?? '' });
    then = calc(steps);
  }
  return { state: then.recommendation === 'Go' ? ('open' as const) : ('far' as const), now: brief(now), then: brief(then), steps, calc, why: then.recommendation === 'Go' ? null : reqs.some((r) => r.mandatory) ? then.explanation : 'The mandatory requirements are not known yet, so Go cannot be planned.' };
}

/** "only" limits the calculation to some of the steps. Nothing is saved. */
export async function tenderPath(user: User, id: string, only?: string[]) {
  const t = await loadTender(user, id), s = await getSettings();
  const a = await one('select * from assessments where tender_id = $1 order by created_at desc limit 1', [t.id]);
  if (!a || !['pursuit', 'administration', 'go_no_go'].includes(t.stage)) return { state: 'none' as const, steps: [] as Step[] };
  const { calc, ...p } = pathToGo(a, t, await q<Req>('select id, text, mandatory, status, category from requirements where tender_id = $1 and replaced_at is null order by mandatory desc, created_at', [t.id]), s);
  if (!only) return { ...p, goAt: s.scoring.goAt };
  const r = calc(p.steps.filter((x) => only.includes(x.id)));
  return { ...p, goAt: s.scoring.goAt, then: { score: r.score, advice: r.recommendation } };
}
