import { agentAi, isPaused, track } from './agents/run';
import { conflict } from './errors';
import { getSettings } from './settings';
import type { Source } from './ai/types';
import { visibility, type User } from './auth';
import { q, type Row } from './db';
import { listTenders } from './register';
import { STAGES, CLOSED, type Stage } from './workflow';
import { daysLeft, fmtClosing } from './text';

const line = (t: Row) => `${t.code} ${t.title}. Client: ${t.client ?? 'not stated'}. Reference: ${t.reference ?? 'not stated'}. Stage: ${STAGES[t.stage as Stage]}. Closing: ${fmtClosing(t as any)}${t.closing_at && !CLOSED.includes(t.stage) ? ` (in ${Math.floor(daysLeft(t.closing_at)!)} days)` : ''}. Responsible: ${t.responsible ?? 'nobody'}. Score: ${t.score ?? 'none'}. Recommendation: ${t.recommendation ?? 'none'}. Pursuit: ${t.pursuit_decision ?? 'not decided'}. Formal decision: ${t.formal_decision ?? 'not decided'}. Documents complete: ${t.documents_complete ? 'yes' : 'no'}.`;

/** Collects facts for a question. Everything is limited to tenders this user may see, before anything reaches the AI. */
async function gather(user: User, question: string, tenderId?: string) {
  const all = await listTenders(user);
  const low = question.toLowerCase();
  let focus = tenderId ? all.filter((t) => t.id === tenderId) : all.filter((t) => low.includes(t.code.toLowerCase()) || (t.reference && low.includes(t.reference.toLowerCase())) || low.includes(t.title.toLowerCase()));
  const src: Omit<Source, 'id'>[] = [];
  for (const t of (tenderId ? focus : all).slice(0, 150)) src.push({ label: `${t.code} register entry`, tenderId: t.id, text: line(t) });
  const v = await visibility(user);
  for (const t of focus.slice(0, 3)) {
    const [as] = await q('select * from assessments where tender_id = $1 order by created_at desc limit 1', [t.id]);
    if (as) src.push({ label: `${t.code} assessment`, tenderId: t.id, text: `Recommendation ${as.recommendation}. ${as.explanation}\nRisks: ${as.risks.join('; ') || 'none listed'}\nGaps: ${as.gaps.join('; ') || 'none listed'}\nMissing information: ${as.missing.join('; ') || 'none'}` });
    const reqs = await q('select * from requirements where tender_id = $1', [t.id]);
    if (reqs.length) src.push({ label: `${t.code} requirements`, tenderId: t.id, text: reqs.map((r) => `- ${r.mandatory ? 'Mandatory' : 'Optional'}: ${r.text} Status: ${r.status}. Response: ${r.response ?? 'none'}`).join('\n') });
    const say = (x: string) => (/^\d{4}-\d\d-\d\dT.*Z$/.test(x) ? fmtClosing({ closing_at: x, closing_has_time: true, timezone: t.timezone }) : x);
    for (const c of await q('select c.*, d.filename from changes c left join documents d on d.id = c.document_id where c.tender_id = $1 order by c.created_at', [t.id]))
      src.push({ label: `${t.code} change${c.filename ? `, ${c.filename}` : ''}`, tenderId: t.id, documentId: c.document_id, text: `${c.created_at.toISOString().slice(0, 10)}: ${c.field.replace(/_/g, ' ')} changed${c.old_value ? ` from ${say(c.old_value)}` : ''} to ${say(c.new_value)}. Origin: ${c.origin}. Status: ${c.status}.${c.quote ? ` Quote: ${c.quote}` : ''}` });
    const docs = await q('select filename, kind, version, created_at from documents where tender_id = $1 order by created_at', [t.id]);
    src.push({ label: `${t.code} document list`, tenderId: t.id, text: docs.map((d) => `- ${d.filename} (${d.kind}, version ${d.version}, added ${d.created_at.toISOString().slice(0, 10)})`).join('\n') || 'No documents.' });
  }
  if (/\b(lost|won|outcome|unsuccessful|lesson|withdrawn|why)\b/.test(low))
    for (const o of await q(`select o.*, t.code, t.title from outcomes o join tenders t on t.id = o.tender_id where ${v.sql}`, [v.param]))
      src.push({ label: `${o.code} outcome`, tenderId: o.tender_id, text: `${o.code} ${o.title}: ${o.outcome}. Reasons: ${o.reasons ?? 'not recorded'}. Feedback: ${o.feedback ?? 'none'}. Lessons: ${o.lessons ?? 'none'}.` });
  // Full-text search. Words are joined with OR so that a natural question still finds passages.
  const terms = [...new Set(low.match(/[a-z0-9]{3,}/g) ?? [])].slice(0, 20).join(' | ');
  const hits = terms ? await q(`select c.body, c.page, d.id as document_id, d.filename, t.id as tender_id, t.code, ts_rank(c.tsv, x) as rank
    from chunks c join documents d on d.id = c.document_id join tenders t on t.id = d.tender_id, to_tsquery('english', $2) x
    where ${v.sql} and c.tsv @@ x and ($3::uuid[] is null or t.id = any($3)) order by rank desc limit 8`, [v.param, terms, focus.length ? focus.map((t) => t.id) : null]).catch(() => []) : [];
  for (const h of hits) src.push({ label: `${h.filename}${h.page ? `, page ${h.page}` : ''} (${h.code})`, tenderId: h.tender_id, documentId: h.document_id, page: h.page, text: h.body });
  return { sources: src.map((s, i) => ({ ...s, id: `S${i + 1}` })), all: tenderId ? focus : all, focus, hits: hits.length };
}

/** One run of the Tender Assistant. The question itself is not written to the run list. */
export async function ask(user: User, question: string, history: { role: string; text: string }[], tenderId?: string) {
  if (await isPaused('assistant')) throw conflict('The Tender Assistant is paused. An administrator can turn it on under Agents.');
  return track('assistant', { label: tenderId ? 'A question about one tender' : 'A question about the register', userId: user.id, tenderIds: tenderId ? [tenderId] : [] }, async (note) => {
    const { sources, all, focus } = await gather(user, question, tenderId);
    const p = agentAi('assistant', await getSettings());
    note({ summary: '', provider: p.name });
    let out;
    if (p.answer) {
      const r = await p.answer({ question, history, sources, today: new Date().toISOString().slice(0, 10) });
      const used = sources.filter((s) => r.sources.includes(s.id)); // ids that do not exist are dropped
      out = { answer: r.answer, sources: used, provider: p.name, unsupported: !used.length };
    } else out = { ...lookup(question, sources, all, focus), provider: p.name };
    const n = out.sources.length;
    note({ summary: n ? `Answered with ${n} source${n === 1 ? '' : 's'}.` : 'No supporting source found.' });
    return out;
  });
}

/** Without a Gemini key: a few fixed kinds of question, answered straight from the database. */
function lookup(question: string, sources: Source[], all: Row[], focus: Row[]) {
  const low = question.toLowerCase();
  const reg = (ts: Row[]) => sources.filter((s) => s.label.endsWith('register entry') && ts.some((t) => t.id === s.tenderId));
  const list = (ts: Row[], empty: string) => ({ answer: ts.length ? ts.map((t) => `- ${t.code} ${t.title}, closing ${fmtClosing(t as any)}`).join('\n') : empty, sources: reg(ts), unsupported: false });
  const pick = (re: RegExp, empty: string) => { const s = sources.filter((x) => re.test(x.label)); return { answer: s.length ? s.map((x) => x.text).join('\n') : empty, sources: s, unsupported: !s.length }; };
  const open = all.filter((t) => !CLOSED.includes(t.stage));
  const words: Record<string, number> = { seven: 7, fourteen: 14, thirty: 30, ten: 10, three: 3, five: 5 };
  const days = low.match(/(\d+|seven|fourteen|thirty|ten|three|five) days?/);
  if (/clos|deadline|due/.test(low) && (days || !focus.length)) { const n = days ? (words[days[1]] ?? +days[1]) : 7; return list(open.filter((t) => { const d = daysLeft(t.closing_at); return d !== null && d >= 0 && d <= n; }), `No open tender closes within ${n} days.`); }
  if (/\blost\b/.test(low)) return pick(/outcome$/, 'No lost tenders are recorded.');
  if (/waiting|approval/.test(low)) return list(open.filter((t) => ['pursuit', 'go_no_go'].includes(t.stage)), 'No tender is waiting for a decision.');
  if (focus.length) {
    if (/who|responsible/.test(low)) return { answer: focus.map((t) => `${t.code}: ${t.responsible ?? 'nobody is assigned yet'}.`).join('\n'), sources: reg(focus), unsupported: false };
    if (/addend|chang/.test(low)) return pick(/ change/, 'No changes are recorded for this tender.');
    if (/why|recommend|risk|gap/.test(low)) return pick(/assessment$/, 'There is no assessment yet.');
    if (/missing|mandatory|require/.test(low)) return pick(/requirements$|assessment$/, 'No requirements are known yet.');
  }
  const docs = sources.filter((s) => s.documentId && !/ change/.test(s.label)).slice(0, 3);
  return { answer: docs.length ? 'These passages are the closest match in the documents.' : 'I could not find this. Open a tender and ask there, or use other words.', sources: docs, unsupported: !docs.length };
}
