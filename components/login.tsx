'use client';
import { useState } from 'react';
import { Fail, send } from './ui';
export function LoginForm() {
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  return <form className="stack" style={{ gap: 16 }} onSubmit={async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await send('/api/login', Object.fromEntries(new FormData(e.currentTarget))); location.href = '/'; } catch (x: any) { setErr(x.message); setBusy(false); }
  }}>
    <label>Email<input name="email" type="email" autoComplete="username" required /></label>
    <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
    <Fail text={err} /><button className="main" disabled={busy} style={{ justifyContent: 'center' }}>{busy ? 'Signing in…' : 'Sign in'}</button>
  </form>;
}
