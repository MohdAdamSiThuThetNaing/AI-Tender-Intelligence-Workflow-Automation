'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { send } from './ui';
/** Reloads the table every 2 seconds, but only while assessments are running. */
export function AutoRefresh({ on }: { on: boolean }) {
  const router = useRouter();
  useEffect(() => { if (!on) return; const t = setInterval(() => router.refresh(), 2000); return () => clearInterval(t); }, [on, router]);
  return null;
}
export function ImportRegister() {
  const input = useRef<HTMLInputElement>(null), router = useRouter(), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  return <><button disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Importing…' : 'Import from Excel'}</button><input ref={input} hidden type="file" accept=".xlsx" onChange={async (e) => {
    const f = new FormData(); if (!e.target.files?.[0]) return; f.append('file', e.target.files[0]); setBusy(true);
    try { const r = await send('/api/register/import', f); setMsg(`${r.created} added, ${r.updated} updated, ${r.conflicts} with conflicts, ${r.unchanged} unchanged. ${r.skipped.join(' ')}`); router.refresh(); } catch (x: any) { setMsg(x.message); } finally { setBusy(false); e.target.value = ''; }
  }} /><span role="status" className="small">{msg}</span></>;
}
