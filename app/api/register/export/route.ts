import { api, file } from '@/lib/api';
import { MIME } from '@/lib/parse';
import { exportRegister } from '@/lib/register';
export const GET = api(null, async ({ user }) => file(await exportRegister(user), 'Tender Register.xlsx', MIME.xlsx));
