import { q, one, type Db } from './db';
import { chunk, ext, MIME, sha256, type Parsed } from './parse';

type NewDoc = { tenderId: string | null; filename: string; content: Buffer; kind?: string; parsed?: Parsed; userId?: string | null };

/** Saves a document. The same content in the same tender is never stored twice; new content under the same name becomes a new version. */
export async function saveDocument(db: Db | undefined, d: NewDoc): Promise<{ id: string; added: boolean }> {
  const hash = sha256(d.content);
  if (d.tenderId) {
    const same = await one('select id from documents where tender_id = $1 and sha256 = $2', [d.tenderId, hash], db);
    if (same) return { id: same.id, added: false };
  }
  const v = d.tenderId ? (await one('select coalesce(max(version), 0) + 1 as v from documents where tender_id = $1 and filename = $2', [d.tenderId, d.filename], db))!.v : 1;
  const row = (await one(`insert into documents (tender_id, filename, mime, size, sha256, content, text, kind, version, parse_status, parse_error, uploaded_by)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,
    [d.tenderId, d.filename.slice(0, 200), MIME[ext(d.filename)] ?? 'application/octet-stream', d.content.length, hash, d.content, d.parsed?.text ?? null, d.kind ?? 'original', v, d.parsed?.status ?? 'pending', d.parsed?.error ?? null, d.userId ?? null], db))!;
  if (d.tenderId && d.parsed?.status === 'ok') {
    const c = chunk(d.parsed.text);
    await q('insert into chunks (document_id, page, body) select $1, p, b from unnest($2::int[], $3::text[]) as x(p, b)', [row.id, c.map((x) => x.page), c.map((x) => x.body)], db);
  }
  return { id: row.id, added: true };
}
/** A document written by the app itself, such as an approval record. */
export const saveGenerated = (db: Db, tenderId: string, filename: string, kind: string, text: string, userId?: string) =>
  saveDocument(db, { tenderId, filename, kind, content: Buffer.from(text), parsed: { status: 'ok', text }, userId });
