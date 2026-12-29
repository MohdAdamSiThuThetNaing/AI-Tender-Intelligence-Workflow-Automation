import { z } from 'zod';
import { api, body } from '@/lib/api';
import { ROLES } from '@/lib/settings';
import { addUser, editUser, resetPassword, switchUser, userList } from '@/lib/users';
const person = { name: z.string().trim().min(2, 'Write the name.').max(100), role: z.enum(ROLES), portfolio: z.string().max(100).nullable() }, id = z.uuid();
const Input = z.discriminatedUnion('action', [z.object({ action: z.literal('add'), email: z.email('Write a full email address.').max(200), ...person }), z.object({ action: z.literal('edit'), id, ...person }), z.object({ action: z.literal('switch'), id, active: z.boolean() }), z.object({ action: z.literal('reset'), id })]);
export const GET = api('settings.manage', async () => ({ users: await userList() }));
export const POST = api('settings.manage', async ({ req, user }) => {
  const a = await body(req, Input);
  if (a.action === 'add') return addUser(user, a);
  if (a.action === 'reset') return resetPassword(user, a.id);
  if (a.action === 'edit') await editUser(user, a.id, a); else await switchUser(user, a.id, a.active);
});
