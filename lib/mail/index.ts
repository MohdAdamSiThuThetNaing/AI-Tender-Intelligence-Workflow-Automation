import { graph } from './graph';
import { simulatedMailbox } from './simulated';
import type { MailProvider } from './types';

const VARS = ['AZURE_TENANT_ID', 'AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET', 'MAIL_ADDRESS'] as const;
/** The only place that chooses a mailbox. Real mail is used only when all four values are set. */
export function mail(): { provider: MailProvider | null; missing: string[] } {
  const v = VARS.map((k) => process.env[k]?.trim() ?? ''), missing = VARS.filter((_, i) => !v[i]);
  if (!missing.length) return { provider: graph({ tenant: v[0], client: v[1], secret: v[2], mailbox: v[3] }), missing: [] };
  // A half-finished set-up must not quietly fall back to the simulation.
  if (missing.length < VARS.length) return { provider: null, missing };
  return { provider: simulatedMailbox(), missing: [] };
}
