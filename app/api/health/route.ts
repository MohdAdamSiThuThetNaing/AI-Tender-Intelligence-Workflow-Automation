import { q } from '@/lib/db';
export const dynamic = 'force-dynamic';
export async function GET() {
  try { await q('select 1 from schema_migrations limit 1'); return Response.json({ ok: true }); }
  catch { return Response.json({ ok: false, message: 'The database is not ready.' }, { status: 503 }); }
}
