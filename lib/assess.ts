import { agentAi, track } from './agents/run';
import type { Judgement } from './ai/types';
import { audit } from './audit';
import { currentLists, listText } from './changed';
import { one, q, tx, type Row } from './db';
import { CRITERIA, getSettings, type Criterion, type Settings } from './settings';
import { daysLeft } from './text';

export type Req = { id: string; text: string; mandatory: boolean; status: 'met' | 'not_met' | 'unknown' };
const NEEDED: [string, string][] = [['reference', 'Reference number'], ['client', 'Client'], ['closing_at', 'Closing date'], ['location', 'Location'], ['scope', 'Scope of work'], ['submission_instructions', 'How to submit']];

export const missingInfo = (t: Row, reqs: unknown[]) => [
  ...NEEDED.filter(([k]) => !t[k]).map(([, l]) => l),
  ...(t.closing_at && !t.closing_has_time ? ['Closing time'] : []), ...(t.timezone_assumed ? ['Timezone (assumed from Settings)'] : []),
  ...(!t.lists?.evaluation?.length ? ['Evaluation criteria'] : []), ...(!reqs.length ? ['Mandatory requirements'] : []),
];

/**
 * The scoring rules, in plain code. The AI judges single criteria; this function does the arithmetic and applies the limits.
 * total = sum(score x weight) / sum(weight), using only criteria that could be judged.
 */
export function score(j: Judgement, t: Row, reqs: Req[], s: Settings) {
  const must = reqs.filter((r) => r.mandatory);
  const failed = must.filter((r) => r.status === 'not_met'), open = must.filter((r) => r.status === 'unknown');
  const pct = (rs: Req[]) => (rs.length ? Math.round((100 * rs.filter((r) => r.status === 'met').length) / rs.length) : null);
  const days = daysLeft(t.closing_at);
  const by = new Map(j.criteria.map((c) => [c.key as Criterion, c]));
  const calc: Partial<Record<Criterion, { score: number | null; reason: string; evidence: string | null }>> = {
    eligibility: { score: pct(must), reason: must.length ? `${must.length - failed.length - open.length} of ${must.length} mandatory requirements are met.` : 'No mandatory requirements are known yet.', evidence: null },
    gaps: { score: pct(reqs), reason: reqs.length ? `${reqs.filter((r) => r.status !== 'met').length} of ${reqs.length} requirements are not shown to be met.` : 'No requirements are known yet.', evidence: null },
    time: days === null ? { score: null, reason: 'The closing date is not known.', evidence: null } : { score: Math.round(100 * Math.min(1, Math.max(0, days / s.scoring.comfortableDays))), reason: days < 0 ? 'The closing date has passed.' : `${Math.floor(days)} days left. ${s.scoring.comfortableDays} days is comfortable.`, evidence: null },
  };
  const criteria = (Object.keys(CRITERIA) as Criterion[]).map((key) => {
    const c = calc[key] ?? by.get(key);
    return { key, label: CRITERIA[key], weight: s.scoring.weights[key], score: c?.score ?? null, reason: c?.reason ?? 'Not judged.', evidence: c?.evidence ?? null, by: calc[key] ? 'calculated' : 'provider' };
  });
  const used = criteria.filter((c) => c.score !== null && c.weight > 0);
  const w = used.reduce((n, c) => n + c.weight, 0);
  const total = w ? Math.round((10 * used.reduce((n, c) => n + c.score! * c.weight, 0)) / w) / 10 : null;

  let recommendation: 'Go' | 'Hold' | 'No-Go' = total === null ? 'Hold' : total >= s.scoring.goAt ? 'Go' : total >= s.scoring.holdAt ? 'Hold' : 'No-Go';
  const why = [total === null ? 'There is not enough information to calculate a score.' : `The score is ${total} out of 100. Go starts at ${s.scoring.goAt} and Hold at ${s.scoring.holdAt}.`];
  if (failed.length) { recommendation = 'No-Go'; why.push(`We do not meet a mandatory requirement, so the recommendation is No-Go whatever the score: ${failed.map((r) => r.text.replace(/\.$/, '')).join('; ')}.`); }
  else if (days !== null && days < 0) { recommendation = 'No-Go'; why.push('The closing date has passed.'); }
  else if (recommendation === 'Go' && (open.length || !must.length)) { recommendation = 'Hold'; why.push(open.length ? `${open.length} mandatory requirement${open.length > 1 ? 's' : ''} must be checked before this can be a Go.` : 'The mandatory requirements are not known yet, so this cannot be a Go.'); }
  // A score built on a few criteria is too weak for a clear advice.
  const all = criteria.reduce((n, c) => n + c.weight, 0);
  if (!failed.length && !(days !== null && days < 0) && total !== null && w < all * 0.6 && recommendation !== 'Hold') { recommendation = 'Hold'; why.push('Too few criteria could be judged for a Go or No-Go advice.'); }
  if (used.length < criteria.length) why.push(`${criteria.length - used.length} of ${criteria.length} criteria could not be judged and are left out of the score.`);
  return { score: total, recommendation, criteria, explanation: why.join(' ') };
}

/** One run of the Go / No-Go Analyst: the model judges, this code checks the requirements and works out the score and the advice. */
export async function assessTender(id: string) {
  const s = await getSettings();
  const t = await one('select * from tenders where id = $1', [id]);
  if (!t) return;
  const reqs = await q('select id, text, mandatory, status, decided_by, rationale from requirements where tender_id = $1 and replaced_at is null order by mandatory desc, created_at', [id]);
  const provider = agentAi('analyst', s);
  return track('analyst', { label: `${t.code} ${t.title}`, tenderIds: [id] }, async (note) => {
  note({ summary: '', provider: provider.name });
  const addenda = (await q('select filename, items from addenda where tender_id = $1 order by created_at', [id])).map((a) => ({ file: a.filename, changes: a.items.filter((x: any) => x.list === 'amendment').map((x: any) => ({ what: x.what, before: x.before, now: x.after })) })).filter((a) => a.changes.length);
  const facts = { title: t.title, client: t.client, location: t.location, project_type: t.project_type, scope: t.scope, closing: t.closing_at, lists: Object.fromEntries(Object.entries(await currentLists(t)).map(([k, v]) => [k, (v as any[]).map((x) => ({ text: listText(x), quote: x.quote }))])), ...(addenda.length ? { addenda } : {}) };
  const j = await provider.judge({ tender: facts, requirements: reqs.map(({ id, text, mandatory }) => ({ id, text, mandatory })), profile: s.profile });
  const verdict = new Map(j.requirements.map((r) => [r.id, r]));

  await tx(async (db) => {
    const now = (await one('select * from tenders where id = $1 for update', [id], db))!;
    for (const r of reqs) if (!r.decided_by) {
      const v = verdict.get(r.id);
      await q(`update requirements set status = $2, rationale = $3 where id = $1 and decided_by is null`, [r.id, v?.status ?? 'unknown', v?.reason ?? null], db);
    }
    const latest = await q<Req>('select id, text, mandatory, status from requirements where tender_id = $1 and replaced_at is null', [id], db);
    const r = score(j, now, latest, s);
    const missing = missingInfo(now, latest);
    const gaps = [...latest.filter((x) => x.status === 'not_met').map((x) => `Not met: ${x.text}`), ...j.gaps];
    const actions = [...latest.filter((x) => x.mandatory && x.status === 'unknown').map((x) => `Check whether we meet: ${x.text}`), ...missing.map((m) => `Find out: ${m}`), ...j.actions];
    await q(`insert into assessments (tender_id, score, recommendation, explanation, criteria, risks, gaps, missing, actions, provider) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, r.score, r.recommendation, [j.summary, r.explanation].filter(Boolean).join(' '), JSON.stringify(r.criteria), JSON.stringify(j.risks), JSON.stringify(gaps), JSON.stringify(missing), JSON.stringify(actions), provider.name], db);
    await q(`update tenders set score = $2, recommendation = $3, stage = case when stage = 'identified' then 'pursuit' else stage end, version = version + 1, updated_at = now() where id = $1`, [id, r.score, r.recommendation], db);
    note({ summary: `${r.recommendation}${r.score === null ? '' : `, score ${r.score}`}` });
    await audit(db, null, 'Assessment completed', { tenderId: id, detail: { score: r.score, recommendation: r.recommendation, provider: provider.name } });
  });
  });
}
