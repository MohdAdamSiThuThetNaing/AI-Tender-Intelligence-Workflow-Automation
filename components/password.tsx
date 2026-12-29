'use client';
import { useState } from 'react';
import { Fail, send } from './ui';
export function PasswordForm({ min, first, email }: { min: number; first: boolean; email: string }) {
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  return <form className="stack" style={{ gap: 16 }} onSubmit={async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>; setErr(''); if (f.next !== f.again) return setErr('The two new passwords are not the same.'); setBusy(true); try { await send('/api/password', { current: f.current, next: f.next }); location.href = '/'; } catch (x: any) { setErr(x.message); setBusy(false); } }}>
    <input type="hidden" autoComplete="username" value={email} readOnly />
    <label>{first ? 'Password from the administrator' : 'Current password'}<input name="current" type="password" autoComplete="current-password" required /></label>
    <label>New password<input name="next" type="password" autoComplete="new-password" minLength={min} required /><span className="small soft" style={{ fontWeight: 400 }}>At least {min} characters.</span></label>
    <label>New password again<input name="again" type="password" autoComplete="new-password" minLength={min} required /></label>
    <Fail text={err} /><div className="row"><button className="main" disabled={busy}>Save password</button>{first ? <button type="button" onClick={() => send('/api/logout').finally(() => { location.href = '/login'; })}>Sign out</button> : <a className="btn" href="/">Cancel</a>}</div></form>;
}
