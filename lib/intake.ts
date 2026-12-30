import { agentAi, track } from './agents/run';
import { CATEGORIES, FIELDS, LISTS, type AiProvider, type Analysis, type Field, type Opportunity } from './ai/types';
import { audit } from './audit';
import { otherClosing } from './closing';
import { one, q, tx, type Db, type Row } from './db';
import { saveDocument } from './documents';
import { enqueue } from './jobs';
import { isAiError } from './label';
import { addendumNo, baseRef, findMatch, names, namesAnother } from './match';
import { ext, locate, parseEmail, parseFile, unzip, type InFile, type Parsed } from './parse';
import { getSettings, type Settings } from './settings';
import { figures, normRef, coversInsurance, sameStatement, similar, validTz, writtenTz, zonedToUtc } from './text';

type Doc = InFile & { parsed: Parsed; id?: string };
type Checked = { value: string; quote: string; page: number | null; filename: string };
/** "wrong": the file names another tender than the chosen one, so nothing was changed. "otherId" is that tender, if it is registered. */
type Outcome = { tenderId?: string; code?: string; outcome: string; note: string; wrong?: boolean; otherId?: string | null; says?: { title: string | null; reference: string | null; client: string | null } };

/** Opens emails and ZIP files and reads every file inside. */
async function open(f: InFile, reader: AiProvider, depth = 0): Promise<Doc[]> {
  const e = ext(f.filename);
  if (e === 'zip' && depth < 2) return (await Promise.all((await unzip(f.content)).map((x) => open(x, reader, depth + 1)))).flat();
  if (e === 'eml') {
    const m = await parseEmail(f.content);
    const inner = depth < 2 ? (await Promise.all(m.attachments.map((a) => open(a, reader, depth + 1).catch((err) => [{ ...a, parsed: { status: 'corrupt', text: '', error: err.message } as Parsed }])))).flat() : [];
    return [{ ...f, parsed: { status: 'ok', text: m.text } }, ...inner];
  }
  let parsed = await parseFile(f);
  if (parsed.status === 'needs_ocr' && reader.ocr) parsed = { status: 'ok', text: await reader.ocr(f.content) };
  return [{ ...f, parsed }];
}

/**
 * Keeps a value only if its quote really is in one of the documents.
 * This is the guard against invented information, whatever the AI returns.
 */
function check(o: Opportunity, docs: Doc[]) {
  const find = (quote: string | null) => { for (const d of docs) { const at = locate(quote, d.parsed.text); if (at) return { page: at.page, filename: d.filename }; } return null; };
  const fields: Partial<Record<Field, Checked>> = {};
  const rejected: string[] = [];
  for (const f of FIELDS) {
    const { value, quote } = o.fields[f];
    if (!value?.trim()) continue;
    const at = find(quote);
    const okShape = f === 'closing' ? /^\d{4}-\d\d-\d\d(T\d\d:\d\d)?$/.test(value) && !isNaN(Date.parse(value.slice(0, 10)))
      : f === 'publication_date' ? /^\d{4}-\d\d-\d\d$/.test(value) && !isNaN(Date.parse(value)) : f === 'timezone' ? validTz(value) : f === 'reference' || f === 'title' ? !!find(value) : true;
    if (at && okShape) fields[f] = { value: value.trim(), quote: quote!, ...at }; else rejected.push(f);
  }
  const lists = Object.fromEntries(LISTS.map((l) => [l, o.lists[l].flatMap((i) => { const at = find(i.quote); if (!at) rejected.push(l); return at ? [{ text: i.text, quote: i.quote, ...at }] : []; })]));
  const requirements = o.requirements.flatMap((r) => { const at = find(r.quote); if (!at) rejected.push('requirement'); return at ? [{ ...r, ...at }] : []; });
  const amendments = (o.amendments ?? []).flatMap((a) => { const at = find(a.quote); if (!at) rejected.push('amendment'); return at && a.after.trim() ? [{ ...a, ...at }] : []; });
  return { fields, lists, requirements, amendments, rejected };
}
type Facts = ReturnType<typeof check>;

const COLUMN: Partial<Record<Field, string>> = { title: 'title', reference: 'reference', client: 'client', publication_date: 'publication_date', location: 'location', project_type: 'project_type', portfolio: 'portfolio', scope: 'scope', submission_instructions: 'submission_instructions' };
const COMPARED: Field[] = ['reference', 'client', 'publication_date', 'closing'];

export const TENDER_COLUMNS = new Set([...Object.values(COLUMN), 'closing_at', 'closing_has_time', 'timezone', 'timezone_assumed']);

/** Writes what a document says into a tender. "addendum" replaces the closing date; other documents only fill gaps and report conflicts. */
async function applyFacts(db: Db, t: Row, facts: Facts, ids: Map<string, string>, addendum: boolean, s: Settings, provider: string, fresh: boolean, newer: number | false = false) {
  const set: Row = {}, evidence: Row = { ...t.evidence };
  const note: string[] = [];
  const proof = (c: Checked) => ({ documentId: ids.get(c.filename), filename: c.filename, quote: c.quote, page: c.page, provider });
  const change = (field: string, old: unknown, val: unknown, c: Checked, status = 'applied') =>
    q('insert into changes (tender_id, field, old_value, new_value, document_id, quote, origin, status) values ($1,$2,$3,$4,$5,$6,$7,$8)', [t.id, field, old ?? null, val, ids.get(c.filename), c.quote, addendum ? 'addendum' : 'document', status], db);

  const f = facts.fields;
  if (f.closing) {
    const written = writtenTz(f.closing.quote);
    const tz = written ?? f.timezone?.value ?? t.timezone ?? s.general.defaultTimezone;
    const at = zonedToUtc(f.closing.value, tz), hasTime = f.closing.value.includes('T');
    // An addendum that gives only a new date keeps no old time: the time must be stated again or checked.
    const old = t.closing_at ? new Date(t.closing_at) : null;
    if (newer && old && +old !== +at) { await change('closing', old.toISOString(), at.toISOString(), f.closing, 'conflict'); note.push(`closing date not changed, because Addendum ${newer} is already applied`); }
    else if (!old || (addendum && +old !== +at)) {
      Object.assign(set, { closing_at: at, closing_has_time: hasTime, timezone: tz, timezone_assumed: !written && !f.timezone && (!t.timezone || t.timezone_assumed) });
      evidence.closing = proof(f.closing);
      // A new date from the client also settles an older question about which date is right.
      if (addendum) await q(`update changes set status = 'rejected' where tender_id = $1 and field = 'closing' and status = 'conflict' and origin = 'document'`, [t.id], db);
      if (!fresh) { await change('closing', old?.toISOString(), at.toISOString(), f.closing); note.push('closing date updated'); }
    } else if (old && +old !== +at) { await change('closing', old.toISOString(), at.toISOString(), f.closing, 'conflict'); note.push('closing date conflicts'); }
  }
  for (const [field, col] of Object.entries(COLUMN) as [Field, string][]) {
    // An addendum has its own issue date. That is not a new publication date of the tender.
    const c = addendum && field === 'publication_date' ? undefined : f[field];
    if (!c || (fresh && field === 'title')) { if (c) evidence[field] = proof(c); continue; }
    if (t[col] === null || t[col] === '') { set[col] = c.value; evidence[field] = proof(c); if (!fresh) { await change(field, null, c.value, c); note.push(`${field.replace(/_/g, ' ')} added`); } continue; }
    const same = field === 'reference' ? normRef(baseRef(t[col])) === normRef(baseRef(c.value)) : field === 'client' ? similar(t[col], c.value) > 0.7 : t[col] === c.value;
    if (COMPARED.includes(field) && !same) { await change(field, t[col], c.value, c, 'conflict'); note.push(`${field.replace(/_/g, ' ')} conflicts`); }
  }
  const lists: Row = { ...t.lists };
  for (const l of LISTS) {
    const have: any[] = [...(lists[l] ?? [])];
    for (const i of facts.lists[l] as any[]) if (!have.some((h) => sameStatement(h.text, i.text))) have.push({ ...i, documentId: ids.get(i.filename) });
    lists[l] = have;
  }
  // A replaced requirement does not come back with another copy of the old document. Only a later addendum can bring its wording back.
  const reqs = await q('select text, quote from requirements where tender_id = $1 and (replaced_at is null or not $2)', [t.id, addendum], db);
  // The AI sometimes names an insurance or a qualification only in its list, not as a requirement. Nobody would check it then, and the advice could be a wrong Go.
  const known: { text: string; quote?: string }[] = [...facts.requirements, ...reqs] as any[], says = known.map((k) => `${k.text} ${k.quote ?? ''}`);
  const covered = (x: string) => says.some((k) => coversInsurance(k, x));
  const missed = [
    ...(facts.lists.insurance as any[]).filter((i) => !covered(i.text) && !i.text.split(/;|,(?!\d)|\band\b/i).filter((x: string) => x.trim()).every(covered)).map((i) => ({ ...i, category: 'insurance' })),
    ...(facts.lists.qualifications as any[]).filter((i) => !known.some((k) => Math.max(similar(k.text, i.text), similar(k.quote, i.quote)) > 0.6)).map((i) => ({ ...i, category: 'experience' })),
  ].map((i) => ({ ...i, mandatory: !/\b(desirable|preferred|optional|advantage)\b/i.test(`${i.text} ${i.quote}`) }));
  let added = 0;
  for (const r of [...facts.requirements, ...missed]) {
    if (reqs.some((x) => sameStatement(x.text, r.text))) continue;
    await q('insert into requirements (tender_id, text, category, mandatory, document_id, quote, page) values ($1,$2,$3,$4,$5,$6,$7)', [t.id, r.text, r.category, r.mandatory, ids.get(r.filename), r.quote, r.page], db);
    reqs.push(r); added++;
  }
  if (added && !fresh) { note.push(`${added} requirement${added > 1 ? 's' : ''} added`); await q(`insert into changes (tender_id, field, new_value, document_id, origin) values ($1,'requirements',$2,$3,$4)`, [t.id, `${added} added`, [...ids.values()][0], addendum ? 'addendum' : 'document'], db); }

  const cols = Object.keys(set);
  const redo = [...cols, ...(set.closing_at ? ['closing'] : [])]; // changed values must be confirmed again
  await q(`update tenders set ${cols.map((c, i) => `${c} = $${i + 5}, `).join('')} lists = $2, evidence = $3,
    confirmed_fields = (select coalesce(array_agg(x), '{}') from unnest(confirmed_fields) x where not x = any($4)), version = version + 1, updated_at = now() where id = $1`,
    [t.id, JSON.stringify(lists), JSON.stringify(evidence), redo, ...cols.map((c) => set[c])], db);
  return note;
}

/** The number of a later addendum that has already set the closing date. Files do not always arrive in order. */
async function newerAddendum(db: Db, tenderId: string, no: number | null, own: string[]): Promise<number | false> {
  if (no === null) return false;
  const past = await q(`select d.filename, d.text from changes c join documents d on d.id = c.document_id where c.tender_id = $1 and c.origin = 'addendum' and c.field = 'closing' and c.status = 'applied' and d.id <> all($2::uuid[])`, [tenderId, own], db);
  const top = Math.max(0, ...past.map((p) => addendumNo(p.text ?? '', p.filename) ?? 0));
  return top > no ? top : false;
}

/** Whether an older requirement states what this amendment replaces: the same old wording, or a number that the new wording no longer has. */
function replaces(a: { before: string | null; after: string }, requirement: string) {
  if (!a.before) return false;
  const now = new Set(figures(a.after)), have = new Set(figures(requirement));
  return similar(a.before, requirement) > 0.55 || figures(a.before).some((n) => n.length > 1 && !/^20\d\d$/.test(n) && !now.has(n) && have.has(n));
}

/** Writes down what this addendum changed. All rows of one transaction carry the same time, which tells them apart from older ones. */
async function noteAddendum(db: Db, t: Row, filename: string, amendments: Facts['amendments']) {
  const changes = await q(`select field, old_value as old, new_value as new, quote, status from changes where tender_id = $1 and created_at = now() and origin = 'addendum' and field <> 'requirements'`, [t.id], db);
  const reqs = await q('select id, text, mandatory, created_at = now() as fresh from requirements where tender_id = $1 and replaced_at is null', [t.id], db);
  const added = reqs.filter((r) => r.fresh).map(({ id, text, mandatory }) => ({ id, text, mandatory }));
  const recheck = reqs.filter((r) => !r.fresh).flatMap((r) => { const near = added.find((n) => similar(n.text, r.text) > 0.55)?.text ?? amendments.find((a) => replaces(a, r.text))?.after; return near ? [{ id: r.id, text: r.text, because: near }] : []; });
  const lists = (await one('select lists from tenders where id = $1', [t.id], db))!.lists;
  const items = [...amendments.map(({ what, before, after, quote }) => ({ list: 'amendment', text: `${what}: ${after}`, what, before, after, quote })),
    ...LISTS.flatMap((l) => (lists[l] ?? []).slice((t.lists[l] ?? []).length).map((x: any) => ({ list: l, text: x.text })))];
  await q('insert into addenda (tender_id, filename, changes, added, recheck, items, after_go) values ($1,$2,$3,$4,$5,$6,$7)', [t.id, filename, JSON.stringify(changes), JSON.stringify(added), JSON.stringify(recheck), JSON.stringify(items), t.formal_decision === 'go'], db);
}

async function attach(db: Db, tenderId: string, docs: Doc[], kind: string, userId: string | null) {
  const ids = new Map<string, string>();
  let added = 0;
  for (const d of docs) { const r = await saveDocument(db, { tenderId, filename: d.filename, content: d.content, parsed: d.parsed, kind, userId }); ids.set(d.filename, r.id); if (r.added) { added++; await audit(db, null, 'Document added', { tenderId, documentId: r.id, detail: { file: d.filename, kind } }); } }
  return { ids, added };
}

async function route(db: Db, a: Analysis, o: Opportunity, docs: Doc[], intake: Row, s: Settings, provider: string): Promise<Outcome> {
  const facts = check(o, docs);
  // An alert email has its own date. That is not the publication date of the tenders in it.
  if (a.category === 'digest') delete facts.fields.publication_date;
  const f = facts.fields;
  const get = (k: Field) => f[k]?.value ?? null;
  const hashes = (await q('select sha256 from documents where id = $1', [intake.document_id], db)).map((r) => r.sha256);
  // Tenders are compared even after a person has chosen, so that the other opportunities in a digest still find their own tender.
  const change = a.category === 'addendum' || a.category === 'deadline_extension';
  const message = ['correspondence', 'go_no_go', 'outcome'].includes(a.category);
  const text = docs.map((d) => d.parsed.text).join('\n');
  const found = await findMatch(db, { reference: get('reference'), title: get('title'), client: get('client'), hashes, text: change || message ? text : undefined });
  const match = intake.target_tender_id && !(a.opportunities.length > 1 && found?.certain)
    ? { tender: (await one('select * from tenders where id = $1', [intake.target_tender_id], db))!, certain: true, why: 'Chosen by a person.' }
    : intake.force_new && !found?.certain ? null : found;

  if (match && intake.target_tender_id === match.tender.id && !intake.confirmed_target) {
    const says = { title: get('title'), reference: get('reference'), client: get('client') }, other = found?.certain && found.tender.id !== match.tender.id ? found.tender.id : null;
    if (other || namesAnother(says, match.tender, change)) return { tenderId: match.tender.id, code: match.tender.code, outcome: 'needs_review', wrong: true, otherId: other, says, note: `This file seems to belong to another tender, not to ${match.tender.code}. Nothing was changed.` };
  }
  if (match && !match.certain) return { tenderId: match.tender.id, code: match.tender.code, outcome: 'needs_review', note: `Possible duplicate of ${match.tender.code}. ${match.why}` };
  if (!match && (change || message) && !intake.force_new) return { outcome: 'needs_review', note: `${CATEGORIES[a.category]}, but its tender is not registered yet. Add the tender document, and this file is read again by itself. Or choose the tender it belongs to.` };

  if (match) {
    const t = (await one('select * from tenders where id = $1 for update', [match.tender.id], db))!;
    const { ids, added } = await attach(db, t.id, docs, change ? 'addendum' : message ? 'correspondence' : 'original', intake.created_by);
    if (!added) return { tenderId: t.id, code: t.code, outcome: 'duplicate', note: `Already registered as ${t.code}. ${match.why} Nothing was changed.` };
    if (message) { await enqueue(db, 'sync', t.id); return { tenderId: t.id, code: t.code, outcome: 'linked', note: a.category === 'outcome' ? 'Filed with the tender. Open it to record the result.' : 'Filed with the tender.' }; }
    const note = await applyFacts(db, t, facts, ids, change, s, provider, false, change && (await newerAddendum(db, t.id, addendumNo(text, intake.filename), [...ids.values()])));
    if (change) await noteAddendum(db, t, intake.filename, facts.amendments);
    await audit(db, null, change ? 'Addendum applied' : 'Document information added', { tenderId: t.id, detail: { changes: note, reason: match.why } });
    await enqueue(db, 'assess', t.id); await enqueue(db, 'sync', t.id);
    return { tenderId: t.id, code: t.code, outcome: change ? 'updated' : 'duplicate', note: `${change ? 'Updated' : 'Already registered as'} ${t.code}. ${note.length ? `Changes: ${note.join(', ')}.` : 'No details changed.'}` };
  }

  const title = get('title') ?? (get('reference') ? `Tender ${get('reference')}` : null);
  if (!title) return { outcome: 'needs_review', note: 'No tender title was found in this document.' };
  const t = (await one('insert into tenders (title, source, created_by, confidential) values ($1,$2,$3,false) returning *', [title.slice(0, 300), intake.filename, intake.created_by], db))!;
  const { ids } = await attach(db, t.id, docs, 'original', intake.created_by);
  // A document can state two closing dates. The earlier one is used, because it is the safe one, and a person decides.
  const c = f.closing, src = c && docs.find((d) => d.filename === c.filename), two = c && src && a.opportunities.length === 1 ? otherClosing(c.value, [src.parsed.text]) : null;
  const second = two && { value: two.value, quote: two.quote, page: locate(two.quote, src!.parsed.text)?.page ?? null, filename: src!.filename };
  const swap = !!second && second.value < c!.value;
  if (swap) facts.fields.closing = second;
  await applyFacts(db, t, facts, ids, false, s, provider, true);
  if (second) {
    const later = swap ? c! : second, now = (await one('select closing_at, timezone from tenders where id = $1', [t.id], db))!;
    await q(`insert into changes (tender_id, field, old_value, new_value, document_id, quote, origin, status) values ($1,'closing',$2,$3,$4,$5,'document','conflict')`,
      [t.id, now.closing_at.toISOString(), zonedToUtc(later.value, writtenTz(later.quote) ?? now.timezone).toISOString(), ids.get(later.filename), later.quote], db);
  }
  await audit(db, null, 'Tender registered', { tenderId: t.id, detail: { from: intake.filename, provider, ...(facts.rejected.length ? { discarded: facts.rejected, why: 'The quoted source text was not found in the document.' } : {}) } });
  await enqueue(db, 'assess', t.id);
  return { tenderId: t.id, code: t.code, outcome: 'created', note: `Registered as ${t.code}.${second ? ' The document states two closing dates. Open it and choose the right one.' : ''}` };
}

/** One run of the Tender Watcher: read a file or email, check every quote, and register or update tenders. */
export async function processIntake(id: string) {
  const intake = await one(`update intakes set status = 'processing', error = null, updated_at = now() where id = $1 and status in ('queued','processing') returning *`, [id]);
  if (!intake) return;
  const file = (await one('select filename, content from documents where id = $1', [intake.document_id]))!;
  return track('watcher', { label: intake.filename, userId: intake.created_by, tenderIds: intake.target_tender_id ? [intake.target_tender_id] : [] }, async (note) => {
  const s = await getSettings();
  const provider = agentAi('watcher', s);
  note({ summary: '', provider: provider.name });
  const review = (error: string) => { note({ summary: error }); return q(`update intakes set status = 'needs_review', error = $2, updated_at = now() where id = $1`, [id, error]); };

  let docs: Doc[];
  try { docs = await open(file as InFile, provider); } catch (e: any) {
    if (isAiError(e)) throw e; // temporary: the job is retried
    return review(e.message);              // a damaged or locked file will not improve by retrying
  }
  const readable = docs.filter((d) => d.parsed.status === 'ok');
  // Two files with the same name inside one ZIP must stay separate documents.
  const seen = new Map<string, number>();
  for (const d of docs) { const n = (seen.get(d.filename) ?? 0) + 1; seen.set(d.filename, n); if (n > 1) d.filename = d.filename.replace(/(\.[^.]+)?$/, ` (${n})$1`); }
  if (!readable.length) {
    if (intake.target_tender_id) await tx(async (db) => { await attach(db, intake.target_tender_id, docs, 'original', intake.created_by); await enqueue(db, 'sync', intake.target_tender_id); });
    return review(docs[0]?.parsed.error ?? 'No readable files were found.');
  }

  const text = readable.map((d) => (docs.length > 1 ? `File: ${d.filename}\n` : '') + d.parsed.text).join('\n\n');
  const a = await provider.analyse({ text, filename: file.filename, portfolios: s.profile.portfolios });

  const created: string[] = [];
  await tx(async (db) => {
    await q('select pg_advisory_xact_lock(7001)', [], db); // one at a time, so two uploads cannot both create the same tender
    let out: Outcome[] = [];
    if (intake.target_tender_id && !a.opportunities.length) {
      await attach(db, intake.target_tender_id, docs, 'original', intake.created_by);
      await enqueue(db, 'sync', intake.target_tender_id);
      out = [{ tenderId: intake.target_tender_id, outcome: 'linked', note: 'Added to the tender.' }];
    } else if (a.category !== 'admin') {
      for (const o of a.opportunities) out.push(await route(db, a, o, docs, intake, s, provider.name));
    }
    created.push(...out.flatMap((x) => (x.outcome === 'created' && x.tenderId ? [x.tenderId] : [])));
    const status = out.some((x) => x.outcome === 'needs_review') || (!out.length && a.category !== 'admin') ? 'needs_review' : 'done';
    const locked = docs.filter((d) => d.parsed.status !== 'ok').map((d) => `${d.filename}: ${d.parsed.error}`);
    await q(`update intakes set status = $2, category = $3, confidence = $4, reason = $5, provider = $6, result = $7, error = $8, updated_at = now() where id = $1`,
      [id, status, a.category, a.confidence, a.reason, provider.name, JSON.stringify(out), locked.join(' ') || null], db);
    note({ summary: [CATEGORIES[a.category] + '.', ...out.map((x) => x.note)].join(' '), tenderIds: [...new Set(out.flatMap((x) => (x.tenderId ? [x.tenderId] : [])))] });
  });
  await readWaiting(created);
  });
}

/** Files do not always arrive in order. An addendum that came before its tender is read again as soon as that tender is registered. */
export async function readWaiting(tenderIds: string[]) {
  if (!tenderIds.length) return;
  const tenders = (await q('select reference from tenders where id = any($1) and reference is not null', [tenderIds]));
  if (!tenders.length) return;
  const waiting = await q(`select i.id, i.filename, d.content from intakes i join documents d on d.id = i.document_id
    where i.status = 'needs_review' and i.target_tender_id is null and not i.force_new and i.category in ('addendum','deadline_extension','correspondence','go_no_go','outcome')
    and not exists (select 1 from jsonb_array_elements(i.result) r where r->>'tenderId' is not null) order by i.created_at limit 50`);
  const found: { id: string; no: number }[] = [];
  for (const w of waiting) {
    const text = (await open({ filename: w.filename, content: w.content }, {} as AiProvider).catch(() => [] as Doc[])).map((d) => d.parsed.text).join('\n');
    if (tenders.some((t) => names(text, t.reference))) found.push({ id: w.id, no: addendumNo(text, w.filename) ?? 0 });
  }
  // One after the other, so that Addendum 01 is read before Addendum 02.
  for (const w of found.sort((a, b) => a.no - b.no)) await tx(async (db) => { if (await one(`update intakes set status = 'queued', updated_at = now() where id = $1 and status = 'needs_review' returning id`, [w.id], db)) await enqueue(db, 'intake', w.id); });
}

export async function createIntake(f: InFile, userId: string | null, targetTenderId?: string, inside?: Db) {
  const run = async (db: Db) => {
    const d = await saveDocument(db, { tenderId: null, filename: f.filename, content: f.content, userId });
    const i = (await one('insert into intakes (document_id, filename, target_tender_id, created_by) values ($1,$2,$3,$4) returning id', [d.id, f.filename, targetTenderId ?? null, userId], db))!;
    await enqueue(db, 'intake', i.id);
    return i.id as string;
  };
  return inside ? run(inside) : tx(run);
}
