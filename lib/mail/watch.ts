import { isPaused } from '../agents/run';
import { audit } from '../audit';
import { asSystem, one, q, tx } from '../db';
import { createIntake } from '../intake';
import { mail } from './index';
import { CursorExpired, MailError, type MailHead, type MailProvider } from './types';

const every = () => Math.max(5, Number(process.env.MAIL_CHECK_SECONDS) || 15);

/** Stores one email and starts the normal intake for it, in one transaction. An email that is already known is left alone. */
async function store(p: MailProvider, m: MailHead, failures: number) {
  if (await one('select 1 from mails where provider = $1 and mailbox = $2 and (external_id = $3 or message_id = $4)', [p.id, p.mailbox, m.externalId, m.messageId])) return false;
  let raw: Buffer | null = null, problem: string | null = null;
  try { raw = await p.raw(m.externalId); if (!raw) return false; } catch (e) {
    // One unreadable email must not block all later ones for ever: after 6 failed checks it is listed without its content.
    if (e instanceof RangeError) problem = e.message; else if (failures >= 6) problem = 'This email could not be fetched. Open it in Outlook.'; else throw e;
  }
  return tx(async (db) => {
    const row = await one(`insert into mails (provider, mailbox, external_id, message_id, subject, sender_name, sender_email, preview, received_at, problem)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict do nothing returning id`, [p.id, p.mailbox, m.externalId, m.messageId, m.subject.slice(0, 500), m.senderName, m.senderEmail, m.preview.slice(0, 500), m.receivedAt, problem], db);
    if (!row) return false;
    if (raw) {
      const name = m.subject.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Email';
      const intake = await createIntake({ filename: `${name}.eml`, content: raw }, null, undefined, db);
      await q('update mails set intake_id = $2 where id = $1', [row.id, intake], db);
    }
    await audit(db, null, 'Email received', { detail: { subject: m.subject, from: m.senderEmail, mailbox: p.name } });
    return true;
  });
}

/** Looks for new emails when it is time. Returns the number of emails that were added. */
export const checkMail = (now = false) => asSystem(() => check(now));
async function check(now: boolean): Promise<number> {
  const { provider: p } = mail();
  if (!p || (await isPaused('watcher'))) return 0; // new email waits in the mailbox
  await q('insert into mailboxes (provider, mailbox) values ($1,$2) on conflict do nothing', [p.id, p.mailbox]);
  const state = await one(`update mailboxes set next_at = now() + interval '3 minutes' where provider = $1 and mailbox = $2 and ($3 or next_at <= now()) returning *`, [p.id, p.mailbox, now]);
  if (!state) return 0;
  const save = (set: string, v: unknown[]) => q(`update mailboxes set ${set} where provider = $1 and mailbox = $2`, [p.id, p.mailbox, ...v]);
  let added = 0, cursor: string | null = state.cursor, since: Date = new Date(+state.started_at - 2000);
  const start = since; // times of emails have whole seconds, so the first two seconds are included
  try {
    for (let i = 0; i < 50; i++) {
      let r;
      try { r = await p.page(cursor, since); } catch (e) {
        if (!(e instanceof CursorExpired) || !cursor) throw e instanceof CursorExpired ? new MailError('Microsoft Graph refused the request.') : e;
        const last = await one('select max(received_at) as at from mails where provider = $1 and mailbox = $2', [p.id, p.mailbox]);
        cursor = null; since = last?.at ? new Date(+last.at - 86_400_000) : since; if (since < start) since = start;
        continue;
      }
      for (const m of r.mails) if (m.receivedAt >= start && (await store(p, m, state.failures))) added++;
      cursor = r.cursor;
      await save(`cursor = $3, next_at = now() + interval '3 minutes'`, [cursor]);
      if (!r.more) break;
    }
    await save(`last_ok_at = now(), last_error = null, failures = 0, next_at = now() + make_interval(secs => $3)`, [every()]);
  } catch (e: any) {
    const wait = Math.max(e instanceof MailError ? e.retryAfter : 0, Math.min(300, every() * 2 ** Math.min(state.failures, 5)));
    const text = e instanceof MailError ? e.message : 'The mailbox could not be reached.';
    console.error(`[mail] ${text}${e instanceof MailError ? '' : ` ${e.message}`}`);
    await save('last_error = $3, failures = failures + 1, next_at = now() + make_interval(secs => $4)', [text, wait]);
  }
  return added;
}
