'use client';
export default function ErrorPage({ reset }: { reset: () => void }) { return <main><h1>This page could not be loaded</h1><p>Your data is safe. Try again in a moment.</p><button className="main" style={{ justifySelf: 'start' }} onClick={reset}>Try again</button></main>; }
