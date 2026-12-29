import type { User } from './auth';
import { tenderDetail } from './detail';
import type { Row } from './db';
import { tenderPath } from './path';
import { daysLeft, fmtClosing } from './text';
import { STAGES, type Stage } from './workflow';

/** Cuts at a word, so that the brief stays on one page. */
export const cut = (s: string, n: number) => { const x = s.replace(/\s+/g, ' ').trim(); return x.length <= n ? x : `${x.slice(0, x.lastIndexOf(' ', n - 1) > n / 2 ? x.lastIndexOf(' ', n - 1) : n - 1)}…`; };
const pick = (xs: string[], n: number, len: number) => ({ shown: xs.slice(0, n).map((x) => cut(x, len)), more: Math.max(0, xs.length - n) });

/** Everything an executive needs for one decision, from saved facts. No AI writes this page. */
export async function decisionBrief(user: User, id: string) {
  const d = await tenderDetail(user, id), t = d.tender, a = d.assessment;
  const path = await tenderPath(user, id), days = daysLeft(t.closing_at), must = d.requirements.filter((r: Row) => r.mandatory);
  const most = d.decisions.length ? 3 : 4;
  // Decisions need room too, so the other parts get shorter once there are some.
  const by = (s: string) => must.filter((r: Row) => r.status === s);
  const judged = ((a?.criteria ?? []) as Row[]).filter((c) => c.by === 'provider' && c.score !== null).sort((x, y) => y.score * y.weight - x.score * x.weight);
  const last = (kind: string) => d.decisions.filter((x: Row) => x.kind === kind).at(-1);
  const ask = t.stage === 'pursuit' ? 'Should we pursue this tender?' : ['administration', 'go_no_go'].includes(t.stage) ? 'Go or No-Go?' : null;
  return {
    t: { id: t.id, code: t.code, title: cut(t.title, 140), client: t.client, reference: t.reference, location: t.location, portfolio: t.portfolio, confidential: t.confidential, scope: t.scope ? cut(t.scope, d.decisions.length ? 170 : 330) : null, stage: STAGES[t.stage as Stage], responsible: d.users.find((u: Row) => u.id === t.responsible_id)?.name ?? null },
    closing: fmtClosing(t as any), days: days === null ? null : Math.floor(days), source: t.evidence?.closing ? `${t.evidence.closing.filename}${t.evidence.closing.page ? `, page ${t.evidence.closing.page}` : ''}` : null,
    ask, assessment: a && { score: a.score, advice: a.recommendation, at: a.created_at, provider: a.provider },
    must: { all: must.length, met: by('met').length, open: by('unknown').length, failed: by('not_met').length },
    good: pick(judged.filter((c) => c.score >= 65).map((c) => `${c.label} (${c.score}): ${c.reason}`), 3, d.decisions.length ? 105 : 150),
    against: pick([...by('not_met').map((r: Row) => `Not met: ${r.text}`), ...((a?.gaps ?? []) as string[]).filter((x) => !x.startsWith('Not met:')), ...((a?.risks ?? []) as string[])], d.decisions.length ? 3 : 4, d.decisions.length ? 110 : 150),
    unknown: pick([...by('unknown').map((r: Row) => `Check: ${r.text}`), ...((a?.missing ?? []) as string[]).map((x) => `Not stated: ${x}`)], d.decisions.length ? 3 : 4, 110),
    path: path.state === 'none' ? null : { ...path, more: Math.max(0, path.steps.length - most), steps: path.steps.slice(0, most).map((x) => ({ ...x, title: cut(x.title.replace(/\.$/, ''), d.decisions.length ? 75 : 110) })) },
    bid: d.bid, warnings: [...(d.addenda.some((x: Row) => !x.reviewed_at) ? ['An addendum has not been read yet.'] : []), ...(d.changes.some((c: Row) => c.status === 'conflict') ? ['Two sources disagree about a detail. A person must choose.'] : []), ...(d.held.length ? ['A file that seems to belong to another tender is waiting.'] : []), ...(t.timezone_assumed ? ['The timezone of the closing date is assumed.'] : [])],
    decisions: [last('pursuit'), last('formal')].filter(Boolean).map((x: any) => ({ kind: x.kind, decision: x.decision, person: x.person, instead: x.instead_of, at: x.created_at, comments: x.comments ? cut(x.comments, 110) : null })),
  };
}
