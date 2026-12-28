import { LIMITS } from '../parse';
import { CursorExpired, MailError, type MailProvider } from './types';

const base = () => (process.env.GRAPH_URL || 'https://graph.microsoft.com').replace(/\/$/, '');
const login = () => (process.env.GRAPH_LOGIN_URL || 'https://login.microsoftonline.com').replace(/\/$/, '');
let token: { value: string; until: number; key: string } | null = null;

export type GraphConfig = { tenant: string; client: string; secret: string; mailbox: string };

/** The app signs in as itself (client credentials). It needs only the permission Mail.Read and never changes or sends an email. */
async function signIn(c: GraphConfig) {
  const key = `${c.tenant}|${c.client}`;
  if (token && token.key === key && token.until > Date.now()) return token.value;
  const r = await fetch(`${login()}/${encodeURIComponent(c.tenant)}/oauth2/v2.0/token`, {
    method: 'POST', signal: AbortSignal.timeout(20_000),
    body: new URLSearchParams({ client_id: c.client, client_secret: c.secret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  });
  const j: any = await r.json().catch(() => ({}));
  // The answer can contain ids of the tenant, so only the short Microsoft error code is kept.
  if (!r.ok || !j.access_token) throw new MailError(`Microsoft refused the sign-in (${String(j.error_description ?? j.error ?? r.status).match(/AADSTS\d+/)?.[0] ?? j.error ?? r.status}). Check the tenant id, client id and client secret.`);
  token = { value: j.access_token, until: Date.now() + (Number(j.expires_in ?? 3600) - 120) * 1000, key };
  return token.value;
}

export function graph(c: GraphConfig): MailProvider {
  const user = `${base()}/v1.0/users/${encodeURIComponent(c.mailbox)}`;
  const get = async (url: string, headers: Record<string, string> = {}, again = true): Promise<Response> => {
    // The token must never go to another address, whatever a saved link says.
    if (!url.startsWith(`${base()}/`)) throw new MailError('The next address did not belong to Microsoft Graph.');
    const r = await fetch(url, { headers: { authorization: `Bearer ${await signIn(c)}`, ...headers }, redirect: 'error', signal: AbortSignal.timeout(60_000) });
    if (r.status === 401 && again) { token = null; return get(url, headers, false); }
    return r;
  };
  const fail = async (r: Response) => {
    const code = ((await r.json().catch(() => null)) as any)?.error?.code ?? r.status;
    if (r.status === 429 || r.status >= 500) throw new MailError(`Microsoft Graph is busy (${code}).`, Number(r.headers.get('retry-after')) || 30);
    if (r.status === 401 || r.status === 403) { token = null; throw new MailError(`Microsoft Graph did not allow access to this mailbox (${code}). An administrator must grant Mail.Read for it.`); }
    if (r.status === 404) throw new MailError(`The mailbox ${c.mailbox} was not found (${code}).`);
    throw new MailError(`Microsoft Graph returned an error (${code}).`);
  };
  return {
    id: 'graph', name: 'Microsoft 365', mailbox: c.mailbox, simulated: false,
    async page(cursor, since) {
      const q = new URLSearchParams({ changeType: 'created', $filter: `receivedDateTime ge ${since.toISOString().replace(/\.\d+Z$/, 'Z')}`, $select: 'subject,from,receivedDateTime,bodyPreview,internetMessageId' });
      const r = await get(cursor ?? `${user}/mailFolders/inbox/messages/delta?${String(q).replace(/\+/g, '%20')}`, { prefer: 'odata.maxpagesize=20' });
      if (r.status === 410 || (cursor && r.status === 400)) throw new CursorExpired();
      if (!r.ok) await fail(r);
      const j: any = await r.json();
      const next = j['@odata.nextLink'] ?? j['@odata.deltaLink'];
      if (!next) throw new MailError('Microsoft Graph sent an incomplete answer.');
      return {
        cursor: next, more: !!j['@odata.nextLink'],
        mails: (j.value ?? []).filter((m: any) => m.id && !m['@removed'] && m.receivedDateTime).map((m: any) => ({
          externalId: m.id, messageId: m.internetMessageId ?? null, subject: m.subject || '(no subject)', senderName: m.from?.emailAddress?.name ?? null,
          senderEmail: m.from?.emailAddress?.address ?? null, preview: m.bodyPreview ?? '', receivedAt: new Date(m.receivedDateTime),
        })),
      };
    },
    async raw(id) {
      const r = await get(`${user}/messages/${encodeURIComponent(id)}/$value`);
      if (r.status === 404) return null;
      if (!r.ok) await fail(r);
      if (Number(r.headers.get('content-length') ?? 0) > LIMITS.file) { await r.body?.cancel(); throw new RangeError('This email is larger than 25 MB.'); }
      const b = Buffer.from(await r.arrayBuffer());
      if (b.length > LIMITS.file) throw new RangeError('This email is larger than 25 MB.');
      return b;
    },
  };
}
