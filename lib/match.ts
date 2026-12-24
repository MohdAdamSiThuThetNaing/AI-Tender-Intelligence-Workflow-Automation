import { q, type Db, type Row } from './db';
import { normRef, similar } from './text';

/** "Stage 1" and "Stage 2", or 2026 and 2027, look alike but are often different tenders. */
const numbers = (s?: string | null) => (s?.match(/\d+/g) ?? []).join(',');

export type Match = { tender: Row; certain: boolean; why: string };

/** Looks for a tender that is already registered. Uses the file itself, reference number, client, title and source. */
export async function findMatch(db: Db | undefined, o: { reference?: string | null; title?: string | null; client?: string | null; hashes: string[] }): Promise<Match | null> {
  if (o.hashes.length && !o.reference && !o.title) return null;
  const rows = await q('select id, code, title, reference, client, source, stage from tenders order by created_at desc', [], db);
  const files = new Set((await q('select distinct tender_id from documents where tender_id is not null and sha256 = any($1)', [o.hashes], db)).map((r) => r.tender_id));
  let maybe: Match | null = null;
  for (const t of rows) {
    const bothRefs = !!normRef(o.reference) && !!normRef(t.reference);
    const sameRef = bothRefs && normRef(o.reference) === normRef(t.reference);
    const title = similar(o.title, t.title), client = o.client && t.client ? similar(o.client, t.client) : null;
    if (sameRef && (client === null || client > 0.5)) return { tender: t, certain: true, why: `Same reference number (${t.reference})${client !== null ? ' and client' : ''}.` };
    if (files.has(t.id) && !(bothRefs && !sameRef) && title > 0.6) return { tender: t, certain: true, why: 'The same file is already stored for this tender.' };
    if (bothRefs && !sameRef) continue; // two different reference numbers are two different tenders
    if (title >= 0.9 && numbers(o.title) === numbers(t.title) && client !== null && client > 0.7) return { tender: t, certain: true, why: 'Same title and client.' };
    if (sameRef || (title >= 0.7 && (client === null || client > 0.5))) maybe ??= { tender: t, certain: false, why: sameRef ? 'Same reference number but a different client.' : 'The title is very similar.' };
  }
  return maybe;
}
