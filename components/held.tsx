'use client';
import { useState } from 'react';
import { Fail, send } from './ui';

/** A file that a person added here, but that names another tender. Nothing has been changed yet. */
export function Held({ h, t, closed, done }: { h: any; t: any; closed: boolean; done: () => Promise<void> }) {
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), says = h.says ?? {};
  const act = async (a: object) => { setBusy(true); setErr(''); try { await send(`/api/intake/${h.id}`, a); await done(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };
  const rows = [['Title', t.title, says.title], ['Reference number', t.reference, says.reference], ['Client', t.client, says.client]];
  return <section className="note warn stack" style={{ gap: 14 }} aria-label="A file that seems to belong to another tender"><div><strong>This file seems to belong to another tender</strong><p>{h.filename} was not added. No date or detail has changed.</p></div>
    <div className="scroll" tabIndex={0} aria-label="Comparison"><table><thead><tr><th scope="col"><span className="sr">Detail</span></th><th scope="col">This tender</th><th scope="col">The file</th></tr></thead><tbody>{rows.map(([l, a, b]) => <tr key={l}><td>{l}</td><td>{a ?? 'Not stated'}</td><td><strong>{b ?? 'Not stated'}</strong></td></tr>)}</tbody></table></div>
    <Fail text={err} />
    <div className="row">{h.other && <button className="main" disabled={busy} onClick={() => act({ action: 'link', tenderId: h.other.id })}>Add it to {h.other.code} {h.other.title}</button>}
      {!closed && <button disabled={busy} onClick={() => act({ action: 'confirm' })}>It does belong here</button>}<button disabled={busy} onClick={() => act({ action: 'dismiss' })}>Do not add it</button></div>
    {!h.other && <p className="small">Its own tender is not registered, or you may not see it. Choose another tender under Home, in Recently added files.</p>}</section>;
}
