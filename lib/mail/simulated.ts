import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseEmail } from '../parse';
import type { MailHead, MailProvider } from './types';

const root = () => resolve(/* turbopackIgnore: true */ process.cwd(), process.env.MAIL_SIM_DIR || '.data/mailbox');
const heads = new Map<string, MailHead>(); // each file is read once

/** A local folder that behaves like a mailbox: every .eml file in it is an email. Nothing reaches Microsoft. */
export const simulatedMailbox = (): MailProvider => ({
  id: 'simulated', name: 'Simulated mailbox', mailbox: 'tenders@example.test', simulated: true,
  async page(_cursor, since) {
    await mkdir(root(), { recursive: true });
    const mails: MailHead[] = [];
    for (const f of (await readdir(root())).filter((x) => x.toLowerCase().endsWith('.eml')).sort()) {
      const key = join(root(), f);
      const have = heads.get(key);
      if (have) { if (have.receivedAt >= since) mails.push(have); continue; }
      const at = (await stat(key)).mtime;
      const m = await parseEmail(await readFile(key)).catch(() => null);
      const from = m?.from.match(/^"?([^"<]*?)"?\s*<([^>]+)>$/);
      const head: MailHead = { externalId: f, messageId: null, subject: m?.subject || f, senderName: from?.[1] || null, senderEmail: from?.[2] ?? m?.from ?? null, preview: (m?.text.split('\n\n').slice(1).join(' ') ?? '').replace(/\s+/g, ' ').slice(0, 250), receivedAt: at };
      heads.set(key, head); if (at >= since) mails.push(head);
    }
    return { mails, cursor: 'folder', more: false };
  },
  async raw(id) { return readFile(join(root(), id)).catch(() => null); },
});
/** Written under a temporary name first, so the watcher never reads half an email. */
export async function dropMail(name: string, content: Buffer) {
  await mkdir(root(), { recursive: true });
  await writeFile(join(root(), `${name}.part`), content); await rename(join(root(), `${name}.part`), join(root(), `${name}.eml`));
}
