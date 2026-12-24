import { api } from '@/lib/api';
import { tenderDetail } from '@/lib/detail';
export const GET = api(null, ({ user, params }) => tenderDetail(user, params.id));
