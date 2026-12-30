import { api } from '@/lib/api';
import { openProblems } from '@/lib/monitor';
export const GET = api('settings.manage', async () => ({ problems: await openProblems() }));
