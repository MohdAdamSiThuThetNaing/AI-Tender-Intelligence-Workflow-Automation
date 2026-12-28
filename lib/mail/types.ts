export type MailHead = { externalId: string; messageId: string | null; subject: string; senderName: string | null; senderEmail: string | null; preview: string; receivedAt: Date };
export interface MailProvider {
  id: 'graph' | 'simulated';
  /** Shown on the page, so nobody mistakes the simulated mailbox for a real one. */
  name: string;
  mailbox: string;
  simulated: boolean;
  /** One page of new emails. "cursor" is saved only after every email of the page is stored, so none can be lost. */
  page(cursor: string | null, since: Date): Promise<{ mails: MailHead[]; cursor: string; more: boolean }>;
  /** The whole email with its attachments, as an .eml file. Null when it no longer exists. */
  raw(externalId: string): Promise<Buffer | null>;
}
/** The saved position is too old. The watcher starts again from the last email it knows. */
export class CursorExpired extends Error {}
export class MailError extends Error { constructor(message: string, public retryAfter = 0) { super(message); } }
