import { asSystem, q } from './db';

export type Source = 'api' | 'page' | 'browser' | 'background';
/** Addresses, keys and passwords never belong in the log, and an id would make every error look new. */
export const clean = (s: string) => s.replace(/\b[a-z]+:\/\/[^\s@/]+@\S+/gi, '[address]').replace(/\bBearer\s+\S+/gi, 'Bearer [hidden]').replace(/\b(AIza|AQ\.)[\w-]{10,}/g, '[key]').replace(/([?&](?:key|token|sig|code)=)[^&\s]+/gi, '$1[hidden]')
  .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, ':id').replace(/\s+/g, ' ').trim().slice(0, 500);

/** Counts the same error once per place. It never throws: a problem with the log must not hide the real problem. */
export async function logError(source: Source, place: string, error: unknown, o: { ref?: string; userId?: string } = {}) {
  const message = clean((error as Error)?.message || String(error)) || 'Unknown error';
  await asSystem(() => q(`insert into app_errors (source, place, message, ref, user_id) values ($1,$2,$3,$4,$5)
    on conflict (source, place, message) where fixed_at is null do update set count = app_errors.count + 1, last_at = now(), ref = coalesce(excluded.ref, app_errors.ref), user_id = coalesce(excluded.user_id, app_errors.user_id)`,
  [source, clean(place.split('?')[0]).slice(0, 200), message, o.ref ?? null, o.userId ?? null])).catch(() => {});
}
