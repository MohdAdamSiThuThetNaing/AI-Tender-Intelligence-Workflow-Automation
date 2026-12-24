import { q, type Db } from './db';
import type { User } from './auth';

export async function audit(db: Db | undefined, user: User | null, action: string, o: { tenderId?: string | null; documentId?: string | null; detail?: object } = {}) {
  await q('insert into audit_log (user_id, actor, action, tender_id, document_id, detail) values ($1,$2,$3,$4,$5,$6)',
    [user?.id ?? null, user?.name ?? 'System', action, o.tenderId ?? null, o.documentId ?? null, JSON.stringify(o.detail ?? {})], db);
}
