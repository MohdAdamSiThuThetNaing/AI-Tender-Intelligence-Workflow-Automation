import { api } from '@/lib/api';
import { tenderPath } from '@/lib/path';
/** What would have to change for the advice to become Go. "with" calculates only some of the steps. Nothing is saved. */
export const GET = api(null, ({ user, params, url }) => { const w = url.searchParams.get('with'); return tenderPath(user, params.id, w === null ? undefined : w.split(',').filter(Boolean).slice(0, 200)); });
