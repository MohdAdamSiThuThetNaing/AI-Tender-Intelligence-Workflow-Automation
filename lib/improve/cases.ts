import type { Judgement } from '../ai/types';
import { ask as askAgent } from '../assistant';
import type { User } from '../auth';
import { one, q, type Row } from '../db';
import { ai } from '../ai';
import { buildDates, eml, tenderText } from '../samples';
import { DEFAULTS, getSettings, type Learner } from '../settings';
import { locate, parseEmail } from '../parse';
import { normRef, similar, wallClock } from '../text';

/** One thing the agent must get right. "run" tries it with a list of lessons. */
export type Case = { key: string; kind: 'built-in' | 'correction'; label: string; expected: string; tenderId?: string; detail: string; run: (rules: string[]) => Promise<{ ok: boolean; got: string }> };

const MAX = 8; // the newest corrections. This keeps the time and the cost of a check small.
const WORD: Record<string, string> = { met: 'Met', not_met: 'Not met', unknown: 'To check' };
const same = (f: string, a: string, b: string) => f === 'reference' ? normRef(a) === normRef(b) : f === 'closing' || f === 'publication_date' ? a.replace(' ', 'T') === b.replace(' ', 'T') : similar(a, b) > 0.85;
const FIELD: Record<string, string> = { title: 'Title', reference: 'Reference number', client: 'Client', location: 'Location', project_type: 'Project type', portfolio: 'Portfolio', closing: 'Closing', publication_date: 'Published' };
/** Two cases about the same document need only one call. */
const once = <T>(f: (rules: string[]) => Promise<T>) => { const m = new Map<string, Promise<T>>(); return (r: string[]) => { const k = JSON.stringify(r); if (!m.has(k)) m.set(k, f(r)); return m.get(k)!; }; };

export async function casesFor(agent: Learner): Promise<Case[]> {
  return agent === 'watcher' ? watcher() : agent === 'analyst' ? analyst() : assistant();
}

async function watcher(): Promise<Case[]> {
  const s = await getSettings(), model = s.agents.watcher.model, d = buildDates();
  const read = (text: string, filename: string) => once((rules) => ai(model, rules).analyse({ text, filename, portfolios: s.profile.portfolios }));
  const tender = read(tenderText({ title: 'Example River Flood Study', ref: 'EX-100', client: 'Example Council', close: d.close, today: d.today, location: 'Queensland', type: 'Flood study', scope: 'Model flood behaviour.', deliverables: ['Flood model'], must: ['Tenderers must hold ISO 9001 quality management certification.', 'Tenderers must hold a current builder licence for construction work.'], evaluation: ['Method 60%', 'Price 40%'], submit: 'Upload to the portal.' }).join('\n'), 'Example.txt');
  const text = async (b: Buffer) => (await parseEmail(b)).text;
  const add = read(await text(eml('Addendum 1 - EX-100', ['Addendum 1', 'Tender title: Example River Flood Study', 'Reference number: EX-100', 'Client: Example Council', `New closing date: ${d.extended} at 2:00 pm AEST`])), 'Addendum.eml');
  const news = read(await text(eml('Office closed on Monday', ['Hello everyone,', 'The office is closed on Monday.'])), 'News.eml');
  const built: Case[] = [
    { key: 'b1', kind: 'built-in', label: 'Finds the title and reference of an invented tender', expected: 'EX-100', detail: '', run: async (r) => { const f = (await tender(r)).opportunities[0]?.fields; return { ok: normRef(f?.reference.value) === 'EX100' && similar(f?.title.value, 'Example River Flood Study') > 0.9, got: f?.reference.value ?? 'Nothing' }; } },
    { key: 'b2', kind: 'built-in', label: 'Finds both requirements of an invented tender', expected: '2', detail: '', run: async (r) => { const n = (await tender(r)).opportunities[0]?.requirements.length ?? 0; return { ok: n === 2, got: String(n) }; } },
    { key: 'b3', kind: 'built-in', label: 'Recognises an addendum', expected: 'Addendum', detail: '', run: async (r) => { const c = (await add(r)).category; return { ok: c === 'addendum' || c === 'deadline_extension', got: c }; } },
    { key: 'b4', kind: 'built-in', label: 'Leaves an ordinary email alone', expected: 'No tender', detail: '', run: async (r) => { const n = (await news(r)).opportunities.length; return { ok: n === 0, got: n ? `${n} tender` : 'No tender' }; } },
  ];
  // A person changed a value. Only the last change of each field counts, and the right value must stand in the document.
  const edits = await q(`select distinct on (c.tender_id, c.field) c.id, c.tender_id, c.field, c.old_value, c.new_value, c.created_at, t.code, t.timezone, t.title
    from changes c join tenders t on t.id = c.tender_id where c.origin = 'person' and c.new_value is not null and c.field = any($1) order by c.tender_id, c.field, c.created_at desc`, [Object.keys(FIELD)]);
  const readers = new Map<string, ReturnType<typeof read>>(), out: (Case & { at: number })[] = [];
  for (const e of edits) {
    const docs = await q(`select id, filename, text from documents where tender_id = $1 and kind = 'original' and text is not null order by created_at`, [e.tender_id]);
    const want: string = e.field === 'closing' ? wallClock(new Date(e.new_value), e.timezone ?? 'UTC') : e.new_value;
    const date = e.field === 'closing' || e.field === 'publication_date';
    const doc = docs.find((x) => (date ? mentions(x.text, want) : e.field === 'portfolio' || !!locate(want, x.text)));
    if (!doc) continue; // the person knew this from somewhere else, so there is nothing to learn from the document
    if (!readers.has(doc.id)) readers.set(doc.id, read(doc.text, doc.filename));
    const go = readers.get(doc.id)!, was = e.old_value && e.field === 'closing' ? wallClock(new Date(e.old_value), e.timezone ?? 'UTC') : e.old_value;
    out.push({ at: +e.created_at, key: e.id, kind: 'correction', tenderId: e.tender_id, label: `${e.code}: ${FIELD[e.field]}`, expected: want.replace('T', ' '),
      detail: `Field: ${e.field}. The agent wrote: ${was ?? 'nothing'}. A person corrected it to: ${want}. Passage: ${passage(doc.text, date ? want.slice(0, 4) : want)}`,
      run: async (r) => { const all = (await go(r)).opportunities, o = all.find((x) => similar(x.fields.title.value, e.title) > 0.6) ?? all[0], got = (o?.fields as any)?.[e.field]?.value ?? null; return { ok: !!got && same(e.field, got, want), got: got?.replace('T', ' ') ?? 'Nothing' }; } });
  }
  return [...built, ...newest(out)];
}

async function analyst(): Promise<Case[]> {
  const s = await getSettings(), model = s.agents.analyst.model;
  const reqs = [['r1', 'Tenderers must hold ISO 9001 quality management certification.', 'met'], ['r2', 'Tenderers must hold a current builder licence for construction work.', 'not_met'], ['r3', 'Tenderers must hold a current diving contractor accreditation.', 'unknown']];
  const base = once((rules) => ai(model, rules).judge({ tender: { title: 'Example River Flood Study', client: 'Example Council', location: 'Queensland', scope: 'Model flood behaviour and recommend measures.' }, requirements: reqs.map(([id, text]) => ({ id, text, mandatory: true })), profile: DEFAULTS.profile }));
  const check = (id: string, want: string, j: Judgement) => { const got = j.requirements.find((x) => x.id === id)?.status ?? 'unknown'; return { ok: got === want, got: WORD[got] }; };
  const built = reqs.map(([id, text, want]): Case => ({ key: id, kind: 'built-in', label: `Invented company: ${text}`, expected: WORD[want], detail: '', run: async (r) => check(id, want, await base(r)) }));
  // Only a clear wrong judgement counts. "To check" was honest: then the profile did not say it (see profileGaps).
  const fixed = await q(`select r.id, r.text, r.mandatory, r.status, r.rationale, t.id as tender_id, t.code, t.title, t.client, t.location, t.project_type, t.scope, t.lists, t.closing_at, a.was, a.at
    from requirements r join tenders t on t.id = r.tender_id
    join lateral (select detail->>'from' as was, (select max(at) from audit_log where tender_id = t.id and action = 'Requirement updated' and detail->>'requirement' = r.text) as at from audit_log
      where tender_id = t.id and action = 'Requirement updated' and detail->>'requirement' = r.text and detail->>'to' is not null order by at limit 1) a on true
    where r.decided_by is not null and a.was in ('met','not_met') and a.was <> r.status`);
  const byTender = new Map<string, (rules: string[]) => Promise<Judgement>>();
  for (const t of new Set(fixed.map((x) => x.tender_id))) {
    const rows = fixed.filter((x) => x.tender_id === t), x = rows[0];
    byTender.set(t, once((rules) => ai(model, rules).judge({ tender: { title: x.title, client: x.client, location: x.location, project_type: x.project_type, scope: x.scope, closing: x.closing_at, lists: x.lists }, requirements: rows.map(({ id, text, mandatory }) => ({ id, text, mandatory })), profile: s.profile })));
  }
  return [...built, ...newest(fixed.map((x) => ({ at: +x.at, key: x.id, kind: 'correction' as const, tenderId: x.tender_id, label: `${x.code}: ${x.text}`, expected: WORD[x.status],
    detail: `Requirement: ${x.text} The agent said: ${x.was}. A person corrected it to: ${x.status}. Reason of the person: ${x.rationale ?? 'none'}`, run: async (r: string[]) => check(x.id, x.status, await byTender.get(x.tender_id)!(r)) })))];
}

async function assistant(): Promise<Case[]> {
  const s = await getSettings(), model = s.agents.assistant.model, d = buildDates(), today = new Date().toISOString().slice(0, 10);
  const sources = [{ id: 'S1', label: 'Example register entry', text: `Example River Flood Study. Client: Example Council. Closing: ${d.close} at 2:00 pm AEST. Responsible: Pat Example.` }];
  const q1 = (question: string) => once((rules) => ai(model, rules).answer!({ question, history: [], sources, today }));
  const close = q1('When does the Example River Flood Study close?'), none = q1('What is the budget of the Example River Flood Study?');
  const day = d.close.split(' ').slice(0, 2);
  const built: Case[] = [
    { key: 'a1', kind: 'built-in', label: 'Answers from a source and names it', expected: d.close, detail: '', run: async (r) => { const a = await close(r); return { ok: day.every((x) => a.answer.includes(x)) && a.sources.includes('S1'), got: a.answer.slice(0, 200) }; } },
    { key: 'a2', kind: 'built-in', label: 'Names no source when the answer is not known', expected: 'No source', detail: '', run: async (r) => { const a = await none(r); return { ok: !a.sources.length, got: a.answer.slice(0, 200) }; } },
  ];
  const bad = await q(`select f.id, f.tender_id, f.asked, f.question, f.answer, f.note, f.created_at, u.id as uid, u.email, u.name, u.role, u.portfolio from answer_feedback f join users u on u.id = f.user_id where not f.good and f.note is not null order by f.created_at desc limit $1`, [MAX]);
  // The question is asked again with the rights of the same person, so it never reaches more than that person may see.
  return [...built, ...bad.map((f): Case => ({ key: f.id, kind: 'correction', tenderId: f.tender_id ?? undefined, label: f.question.slice(0, 160), expected: f.note.slice(0, 300),
    detail: `Question: ${f.question}\nAnswer that was wrong: ${f.answer.slice(0, 1500)}\nWhat the person said about it: ${f.note}`,
    run: async (r) => { const user: User = { id: f.uid, email: f.email, name: f.name, role: f.role, portfolio: f.portfolio }; const a = await askAgent(user, f.question, [], f.tender_id ?? undefined, { agent: f.asked, rules: r }); return { ok: await ai(model).grade!({ question: f.question, answer: a.answer, wish: f.note }), got: a.answer.slice(0, 200) }; } }))];
}

const newest = <T extends { at: number }>(xs: T[]) => xs.sort((a, b) => b.at - a.at).slice(0, MAX).map(({ at, ...c }) => c);
const passage = (text: string, near: string) => { const i = text.toLowerCase().indexOf(near.toLowerCase()); return (i < 0 ? text.slice(0, 500) : text.slice(Math.max(0, i - 250), i + 250)).replace(/\s+/g, ' '); };
const MONTHS = 'January February March April May June July August September October November December'.split(' ');
/** Whether a document names this day, in one of the usual ways to write a date. */
export function mentions(text: string, iso: string) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number), M = MONTHS[m - 1], z = (n: number) => `0?${n}`;
  return new RegExp(`\\b(?:${z(d)}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${M.slice(0, 3)}[a-z]*\\.?,?\\s+${y}|${M.slice(0, 3)}[a-z]*\\.?\\s+${z(d)}(?:st|nd|rd|th)?,?\\s+${y}|${z(d)}[/.-]${z(m)}[/.-]${y}|${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')})\\b`, 'i').test(text);
}

/** How many corrections people have made since a moment. Counting costs nothing, so it can run often. */
export async function newCorrections(agent: Learner, since: Date | null): Promise<number> {
  const at = since ?? new Date(0);
  const sql = agent === 'watcher' ? `select count(*)::int as n from changes where origin = 'person' and new_value is not null and field = any($2) and created_at > $1`
    : agent === 'analyst' ? `select count(*)::int as n from audit_log where action = 'Requirement updated' and detail->>'from' in ('met','not_met') and detail->>'to' is not null and detail->>'to' <> detail->>'from' and at > $1`
    : 'select count(*)::int as n from answer_feedback where not good and note is not null and created_at > $1';
  return (await one(sql, agent === 'watcher' ? [at, Object.keys(FIELD)] : [at]))!.n;
}
/** Requirements that the profile did not answer, but a person did. The profile is the right place for this, not a prompt. */
export const profileGaps = (sql: string, param: string): Promise<Row[]> => q(`select distinct on (r.id) r.id, r.text, r.status, r.rationale, t.id as tender_id, t.code from requirements r join tenders t on t.id = r.tender_id
  join audit_log a on a.tender_id = t.id and a.action = 'Requirement updated' and a.detail->>'requirement' = r.text and a.detail->>'from' = 'unknown' and a.detail->>'to' = r.status
  where r.decided_by is not null and r.replaced_at is null and r.status <> 'unknown' and ${sql} order by r.id, a.at desc limit 20`, [param]);
