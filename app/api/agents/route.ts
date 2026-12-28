import { agentsOverview } from '@/lib/agents/overview';
import { api } from '@/lib/api';
export const GET = api(null, async ({ user }) => agentsOverview(user));
