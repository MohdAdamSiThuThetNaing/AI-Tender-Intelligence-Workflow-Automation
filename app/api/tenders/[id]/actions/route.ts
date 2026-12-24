import { api, body } from '@/lib/api';
import { act, Action } from '@/lib/workflow';
/** The only way to change a tender. lib/workflow.ts checks role, stage and version for each action. */
export const POST = api(null, async ({ req, user, params }) => act(user, params.id, await body(req, Action)));
