export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.NEXT_PHASE !== 'phase-production-build') (await import('./lib/jobs')).startWorker();
}
/** Pages only. API routes write their own errors. */
export async function onRequestError(err: unknown, req: { path: string; method: string }) {
  console.error(JSON.stringify({ level: 'error', at: new Date().toISOString(), method: req.method, path: req.path, message: (err as Error)?.message }));
  if (process.env.NEXT_RUNTIME === 'nodejs') await (await import('./lib/errorlog')).logError('page', req.path, err, { ref: (err as { digest?: string })?.digest });
}
