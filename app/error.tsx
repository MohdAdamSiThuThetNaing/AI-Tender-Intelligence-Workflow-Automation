'use client';
import { useEffect } from 'react';
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // The server already knows an error with a digest. Only an error of the browser has to be reported.
  useEffect(() => { if (!error.digest) fetch('/api/system/error', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: String(error.message).slice(0, 500), path: location.pathname }) }).catch(() => {}); }, [error]);
  return <main><h1>This page could not be loaded</h1><p>Your data is safe. Try again in a moment.</p>{error.digest && <p className="soft">Error number: {error.digest}</p>}<button className="main" style={{ justifySelf: 'start' }} onClick={reset}>Try again</button></main>;
}
