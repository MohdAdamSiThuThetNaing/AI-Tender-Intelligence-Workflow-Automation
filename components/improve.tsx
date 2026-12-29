'use client';
import { useState } from 'react';
import { fmtClosing } from '@/lib/text';
type Run = (a: object) => Promise<boolean>;
const NAME: Record<string, string> = { closing: 'Closing', reference: 'Reference number', client: 'Client', publication_date: 'Published', location: 'Location', project_type: 'Project type', portfolio: 'Portfolio', scope: 'Scope of work', submission_instructions: 'How to submit', title: 'Title',
  deliverables: 'Deliverables', evaluation: 'Evaluation criteria', qualifications: 'Qualifications and experience', insurance: 'Insurance', risks: 'Contract terms to watch' };
const money = (n: number, c: string) => `${c} ${Math.round(n).toLocaleString('en-AU')}`;

/** What one addendum changed: old value, new value, and which requirements need another look. */
export function Addendum({ x, d, run, busy, closed }: { x: any; d: any; run: Run; busy: boolean; closed: boolean }) {
  const [why, setWhy] = useState(''), [back, setBack] = useState(false), t = d.tender, editor = d.permissions['tender.edit'] && !closed;
  const show = (f: string, v: string | null) => (v === null ? 'Not stated' : f === 'closing' ? fmtClosing({ closing_at: v, closing_has_time: true, timezone: t.timezone }) : v);
  const amended = x.items.filter((i: any) => i.list === 'amendment'), others = x.items.filter((i: any) => i.list !== 'amendment');
  const nothing = !x.changes.length && !x.added.length && !x.items.length;
  const inside = <>
    {nothing && <p>No detail, requirement or list entry changed. Read the document itself to be sure.</p>}
    {x.changes.length > 0 && <div className="scroll" tabIndex={0} aria-label="Changed details"><table><thead><tr><th scope="col">What</th><th scope="col">Before</th><th scope="col">Now</th></tr></thead><tbody>{x.changes.map((c: any, i: number) => <tr key={i}><td>{NAME[c.field] ?? c.field}{c.status === 'conflict' && <div className="small">A person must choose</div>}</td><td className="was">{show(c.field, c.old)}</td><td><strong>{show(c.field, c.new)}</strong>{c.quote && <blockquote>“{c.quote}”</blockquote>}</td></tr>)}</tbody></table></div>}
    {amended.length > 0 && <div className="scroll" tabIndex={0} aria-label="What the addendum says"><h3>What the addendum says</h3><table><thead><tr><th scope="col">What</th><th scope="col">Before</th><th scope="col">Now</th></tr></thead><tbody>{amended.map((a: any, i: number) => <tr key={i}><td>{a.what}</td><td className="was">{a.before ?? 'Not stated'}</td><td><strong>{a.after}</strong></td></tr>)}</tbody></table></div>}
    {x.added.length > 0 && <div><h3>New requirements ({x.added.length})</h3><ul>{x.added.map((r: any) => <li key={r.id}>{r.text}{r.mandatory && ' (mandatory)'}</li>)}</ul></div>}
    {others.length > 0 && <div><h3>Also new</h3><ul>{others.map((r: any, i: number) => <li key={i}>{NAME[r.list]}: {r.text}</li>)}</ul></div>}
    {x.recheck.length > 0 && <div><h3>Check these again</h3><ul className="list">{x.recheck.map((r: any) => { const gone = d.replaced.find((o: any) => o.id === r.id); return <li key={r.id} className="stack" style={{ gap: 6 }}><span className={gone && 'was'}>{r.text}</span><span className="small soft">{gone ? 'Now' : 'Changed or close to'}: {r.next}</span>
      {gone ? <span className="row small"><span className="tag good">Replaced</span><span className="soft">by {gone.replaced_by_name}</span>{editor && gone.replaced_addendum === x.id && <button className="link" disabled={busy} aria-label={`Undo: ${r.text}`} onClick={() => run({ action: 'replace_requirement', addendumId: x.id, requirementId: r.id, undo: true })}>Undo</button>}</span>
        : editor && <button style={{ justifySelf: 'start' }} disabled={busy} aria-label={`Replace: ${r.text}`} onClick={() => run({ action: 'replace_requirement', addendumId: x.id, requirementId: r.id })}>Replaced by the addendum</button>}</li>; })}</ul>
      {editor && x.recheck.some((r: any) => !d.replaced.some((o: any) => o.id === r.id)) && <p className="small soft">A replaced requirement leaves the score and the lists. The new rule takes its place, and the history keeps both. If a part of the old text still counts, leave it in the list.</p>}</div>}
  </>;
  if (x.reviewed_at) return <details className="card"><summary>{x.filename}: read by {x.reader}</summary>{inside}</details>;
  return <section className="card now"><div><h2>An addendum changed this tender</h2><p className="soft">{x.filename}</p></div>{inside}
    {x.after_go && <p className="note warn">Go was decided before this addendum arrived. Check that the decision still holds.</p>}
    {editor ? <><div className="row"><button className="main" disabled={busy} onClick={() => run({ action: 'review_addendum', addendumId: x.id })}>I have read this</button>{x.after_go && ['proposal', 'submission'].includes(t.stage) && !back && <button disabled={busy} onClick={() => setBack(true)}>Send back to Go / No-Go…</button>}</div>
      {back && <form className="stack" onSubmit={(e) => { e.preventDefault(); run({ action: 'reopen_formal', comments: why }).then((ok) => ok && setBack(false)); }}><label>Why must the decision be made again?<textarea required value={why} onChange={(e) => setWhy(e.target.value)} /></label><div className="row"><button className="main" disabled={busy}>Send back</button><button type="button" onClick={() => setBack(false)}>Cancel</button></div></form>}</>
      : !closed && <p className="soft">Waiting for the Tender Coordinator to read it.</p>}</section>;
}

/** What the bid costs, beside the decision. Hours and contract value come from a person, never from AI. */
export function BidCost({ d, run, busy, closed }: { d: any; run: Run; busy: boolean; closed: boolean }) {
  const b = d.bid, [edit, setEdit] = useState(false), editor = d.permissions['tender.edit'] && !closed;
  const num = (v: FormDataEntryValue | null) => (v === null || v === '' ? null : Number(v));
  if (b.hours === null && !editor) return null;
  return <section className="card"><div className="row between"><h2>Cost to bid</h2>{editor && !edit && <button className="link" onClick={() => setEdit(true)}>{b.hours === null ? 'Estimate' : 'Change'}</button>}</div>
    {edit ? <form className="stack" style={{ gap: 14 }} onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); if (await run({ action: 'bid_cost', hours: num(f.get('hours')), value: num(f.get('value')) })) setEdit(false); }}>
      <label>Hours to prepare the bid<input name="hours" type="number" min={0} step="0.5" defaultValue={b.hours ?? ''} /></label><label>Contract value in {b.currency} (optional)<input name="value" type="number" min={0} step="any" defaultValue={b.value ?? ''} /></label>
      <div className="row"><button className="main" disabled={busy}>Save</button><button type="button" onClick={() => setEdit(false)}>Cancel</button></div></form>
      : b.hours === null ? <p className="soft">Nobody has estimated the hours yet.</p> : <><p className="cost">{b.cost === null ? `${b.hours} h` : money(b.cost, b.currency)}</p>
        <p className="small soft">{b.cost === null ? 'Set an hourly rate in Settings to see the cost.' : `${b.hours} hours at ${money(b.hourlyRate, b.currency)}`}{b.share !== null && `. This is ${(b.share * 100).toFixed(1)}% of the contract value.`}</p>
        {b.perWin !== null ? <p className="small">We won {Math.round(b.winRate * 100)}% of {b.decided} decided tenders. At that rate, one win costs about {money(b.perWin, b.currency)} in bids of this size.</p> : b.cost !== null && <p className="small soft">The win rate appears here after 5 decided tenders. There are {b.decided} so far.</p>}</>}</section>;
}
export const StandIn = ({ name }: { name?: string | null }) => name ? <p className="note">You decide for {name}, who is away. The record shows both names.</p> : null;
