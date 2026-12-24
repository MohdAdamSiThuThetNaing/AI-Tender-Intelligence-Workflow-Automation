import { z } from 'zod';
import { api, body } from '@/lib/api';
import { audit } from '@/lib/audit';
import { q, tx } from '@/lib/db';
import { badRequest } from '@/lib/errors';
import { getSettings, SCHEMAS, type SettingKey } from '@/lib/settings';
export const GET = api('settings.manage', () => getSettings());
export const PUT = api('settings.manage', async ({ req, user }) => {
  const { key, value } = await body(req, z.object({ key: z.enum(Object.keys(SCHEMAS) as [SettingKey, ...SettingKey[]]), value: z.unknown() }));
  const v = SCHEMAS[key].parse(value) as any;
  if (key === 'permissions' && !v['settings.manage'].includes('administrator')) throw badRequest('Administrators must keep access to Settings.');
  await tx(async (db) => {
    const old = (await getSettings(db))[key];
    await q('insert into settings (key, value, updated_by) values ($1,$2,$3) on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()', [key, JSON.stringify(v), user.id], db);
    await audit(db, user, 'Settings changed', { detail: { key, before: old, after: v } });
  });
});
