export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.NEXT_PHASE !== 'phase-production-build') (await import('./lib/jobs')).startWorker();
}
export async function onRequestError(err: unknown, req: { path: string; method: string }) {
  console.error(JSON.stringify({ level: 'error', at: new Date().toISOString(), method: req.method, path: req.path, message: (err as Error)?.message }));
}
