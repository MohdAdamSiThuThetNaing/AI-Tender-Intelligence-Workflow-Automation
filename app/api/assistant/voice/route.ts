import { api } from '@/lib/api';
import { AppError, badRequest } from '@/lib/errors';
import { isAiError, plain } from '@/lib/label';
import { MAX_BYTES, MAX_SECONDS, transcribe } from '@/lib/voice';

const tooLong = () => badRequest(`Keep a spoken question under ${MAX_SECONDS} seconds.`);
export const POST = api(null, async ({ req, user }) => {
  if (Number(req.headers.get('content-length')) > MAX_BYTES) throw tooLong();
  // Read in parts, so that a request without a length cannot fill the memory.
  const parts: Uint8Array[] = []; let size = 0;
  if (req.body) for await (const p of req.body as any) { size += p.length; if (size > MAX_BYTES) throw tooLong(); parts.push(p); }
  try { return await transcribe(user, Buffer.concat(parts)); }
  catch (e: any) { if (isAiError(e)) throw new AppError(503, `${plain(e.message)} Try again, or type your question.`, 'ai_unavailable'); throw e; }
});
