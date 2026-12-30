import { allRows, q, type Db, type Row } from './db';
import { normRef, similar } from './text';

/** "Stage 1" and "Stage 2", or 2026 and 2027, look alike but are often different tenders. */
const numbers = (s?: string | null) => (s?.match(/\d+/g) ?? []).join(',');

/** The number of the tender itself. An amendment often adds its own part to it: "RFP-7 / ADD-01" belongs to RFP-7. */
export const baseRef = (s?: string | null) => (s ?? '').replace(/[\s/|,;:._\-\u2013\u2014(]+(add(endum)?|amend(ment)?|corrigendum)\b\W*(no|number)?[^A-Za-z]*$/i, '');
const sameNumber = (a?: string | null, b?: string | null) => !!normRef(baseRef(a)) && normRef(baseRef(a)) === normRef(baseRef(b));
/** Whether the text names this number. "RFP-10" is not found in "RFP-101", and very short numbers are never searched. */
export function names(text: string, reference?: string | null) {
  const parts = baseRef(reference).toUpperCase().match(/[A-Z]+|\d+/g) ?? [];
  if (parts.join('').length < 6 || !parts.some((p) => /\d/.test(p))) return false;
  return new RegExp(`(?<![A-Z0-9])${parts.join('[^A-Z0-9]*')}(?![A-Z0-9])`).test(text.toUpperCase());
}
/** The number of an addendum, from its heading or its file name. */
export function addendumNo(text: string, filename: string) {
  for (const s of [text.replace(/\[\[page \d+\]\]/g, '').slice(0, 600), filename.replace(/_/g, ' ')]) { const m = s.match(/\b(?:add(?:endum)?|amendment|corrigendum)\s*(?:no\.?|number|#)?\s*[-:]?\s*0*(\d{1,2})\b/i); if (m) return +m[1]; }
  return null;
}

type Names = { reference?: string | null; title?: string | null; client?: string | null };
/** Whether a file clearly names another tender than the one a person chose. A missing detail never counts against it. */
export function namesAnother(file: Names, t: Names, change: boolean) {
  const refs = !!normRef(file.reference) && !!normRef(t.reference);
  if (refs && sameNumber(file.reference, t.reference)) return false;
  const client = !!file.client && !!t.client && similar(file.client, t.client) < 0.5, title = !!file.title && !!t.title && similar(file.title, t.title) < 0.6;
  // Another document of the same client may have its own number. An addendum with another number may not.
  return refs ? client || (title && change) : client && title;
}

export type Match = { tender: Row; certain: boolean; why: string };

/** Looks for a tender that is already registered. Uses the file itself, reference number, client, title and source. */
export async function findMatch(db: Db | undefined, o: { reference?: string | null; title?: string | null; client?: string | null; hashes: string[]; text?: string }): Promise<Match | null> {
  if (o.hashes.length && !o.reference && !o.title && !o.text) return null;
  // All tenders count, also those this person may not see. Otherwise a second copy could be registered.
  const [rows, files] = await allRows(db, async () => [await q('select id, code, title, reference, client, source, stage from tenders order by created_at desc', [], db),
    new Set((await q('select distinct tender_id from documents where tender_id is not null and sha256 = any($1)', [o.hashes], db)).map((r) => r.tender_id))] as const);
  let maybe: Match | null = null;
  for (const t of rows) {
    const bothRefs = !!normRef(o.reference) && !!normRef(t.reference);
    const sameRef = bothRefs && sameNumber(o.reference, t.reference);
    const title = similar(o.title, t.title), client = o.client && t.client ? similar(o.client, t.client) : null;
    if (sameRef && (client === null || client > 0.5)) return { tender: t, certain: true, why: `Same reference number (${t.reference})${client !== null ? ' and client' : ''}.` };
    if (files.has(t.id) && !(bothRefs && !sameRef) && title > 0.6) return { tender: t, certain: true, why: 'The same file is already stored for this tender.' };
    if (bothRefs && !sameRef) continue; // two different reference numbers are two different tenders
    if (title >= 0.9 && numbers(o.title) === numbers(t.title) && client !== null && client > 0.7) return { tender: t, certain: true, why: 'Same title and client.' };
    if (sameRef || (title >= 0.7 && (client === null || client > 0.5))) maybe ??= { tender: t, certain: false, why: sameRef ? 'Same reference number but a different client.' : 'The title is very similar.' };
  }
  // "text" is given for an amendment or a message about a tender. Its text names the tender, also when the AI did not return the number.
  if (o.text) { const named = rows.filter((t) => names(o.text!, t.reference)); if (named.length === 1) return { tender: named[0], certain: true, why: `The document names the reference number ${named[0].reference}.` }; }
  return maybe;
}
