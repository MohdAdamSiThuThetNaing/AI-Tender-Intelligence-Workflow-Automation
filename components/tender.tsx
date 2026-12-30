'use client';
import { useCallback, useEffect, useState } from 'react';
import { plain } from '@/lib/label';
import { fmtClosing } from '@/lib/text';
import { recTone } from '@/lib/tone';
import { AddCalendar } from './calendar';
import { Chat } from './chat';
import { DateBlock } from './date';
import { Folder } from './folder';
import { Addendum, BidCost, StandIn } from './improve';
import { usePages } from './pager';
import { Upload } from './today';
import { Held } from './held';
import { PathToGo } from './path';
import { Fail, send } from './ui';
import { Progress } from './working';

const FLOW = [['identified', 'Identified'], ['pursuit', 'Pursuit'], ['administration', 'Preparation'], ['go_no_go', 'Go / No-Go'], ['proposal', 'Proposal'], ['submission', 'Submission'], ['awaiting', 'Awaiting result']] as const;
const END: Record<string, string> = { won: 'Won', lost: 'Lost', withdrawn: 'Withdrawn', declined: 'Declined' };
const DEC: Record<string, string> = { pursue: 'Pursue', decline: 'Decline', more_info: 'More information needed', go: 'Go', no_go: 'No-Go', hold: 'Hold' };
const REQ: Record<string, [string, string]> = { met: ['Met', 'good'], not_met: ['Not met', 'bad'], unknown: ['To check', 'warn'] };
const LABEL: Record<string, string> = { title: 'Title', reference: 'Reference number', client: 'Client', closing: 'Closing', publication_date: 'Published', location: 'Location', project_type: 'Project type', portfolio: 'Portfolio', scope: 'Scope of work', submission_instructions: 'How to submit', requirements: 'Requirements', timezone: 'Timezone' };
const when = (d: string) => new Date(d).toLocaleString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const localIn = (d: string | null, tz: string, time: boolean) => { if (!d) return ''; const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(d)).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}${time ? ` ${p.hour}:${p.minute}` : ''}`; };
const formData = (f: HTMLFormElement) => Object.fromEntries(new FormData(f)) as Record<string, string>;
type Run = (a: object) => Promise<boolean>;

const Proof = ({ e }: { e?: any }) => e?.quote ? <details className="small"><summary>Source</summary><blockquote>“{e.quote}”</blockquote><span className="soft">{e.documentId ? <a href={`/api/documents/${e.documentId}`}>{e.filename ?? 'Document'}</a> : e.filename}{e.page ? `, page ${e.page}` : ''}{e.provider ? `. Read by: ${plain(e.provider)}` : ''}</span></details> : null;

export function TenderView({ initial, portfolios, isAi }: { initial: any; portfolios: string[]; isAi: boolean }) {
  const [d, setD] = useState(initial), [tab, setTab] = useState('Overview'), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [wait, setWait] = useState(false);
  const t = d.tender, can = d.permissions;
  const load = useCallback(async () => { const x = await send(`/api/tenders/${t.id}`, undefined, 'GET').catch(() => null); if (x) { setD(x); if (!x.busy) setWait(false); } }, [t.id]);
  const first = t.stage === 'identified' && !d.analystPaused && d.jobError?.status !== 'failed'; // the first assessment is on its way
  const working = d.busy || wait || first;
  useEffect(() => { if (!working) return; const i = setInterval(load, 1500); return () => clearInterval(i); }, [working, load]);
  const run: Run = async (a) => {
    setBusy(true); setErr('');
    try { await send(`/api/tenders/${t.id}/actions`, { version: t.version, ...a }); setWait(true); return true; } catch (e: any) { setErr(e.message); return false; } finally { await load(); setBusy(false); }
  };
  const now = FLOW.findIndex(([k]) => k === t.stage), closed = t.stage in END;
  const reqs = d.requirements, docs = d.documents;
  const tabs = ['Overview', `Requirements (${reqs.length})`, `Documents (${docs.length})`, 'Folder', 'Ask', 'History'];
  const history = usePages(d.audit as any[], { size: 12, noun: 'entries', label: (a) => when(a.at) });
  const conflicts = d.changes.filter((c: any) => c.status === 'conflict');
  const show = (c: any, v: string | null) => (v === null ? 'empty' : c.field === 'closing' ? fmtClosing({ closing_at: v, closing_has_time: true, timezone: t.timezone }) : v);

  return <>
    <div className="hero"><div className="head"><DateBlock t={t} open={!closed && t.stage !== 'awaiting'} big /><div className="stack"><div className="row"><span className="soft">{t.code}</span>{t.confidential && <span className="tag warn">Confidential</span>}{closed && <span className={`tag ${t.stage === 'won' ? 'good' : ''}`}>{END[t.stage]}</span>}{working && <span className="tag info" role="status"><i className="spin" aria-hidden="true" />Updating…</span>}</div>
      <h1>{t.title}</h1><p className="soft">{t.client ?? 'Client not stated'}. Closing: {fmtClosing(t)}</p></div>{!closed && t.stage !== 'awaiting' && t.closing_at && new Date(t.closing_at) > new Date() && <AddCalendar t={t} />}</div>
    {!closed && <ol className="stages" aria-label="Progress">{FLOW.map(([k, l], i) => <li key={k} className={i < now ? 'past' : i === now ? `now ${first ? 'busy' : ''}` : ''} aria-current={i === now ? 'step' : undefined}><i aria-hidden="true">{i < now && <svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.600"><path d="M2 7.500l3.500 3.500L12 3.500" /></svg>}</i>{l}{i < now && <span className="sr"> (done)</span>}{i === now && <small>In progress</small>}</li>)}</ol>}</div>
    <Fail text={err} />
    {t.sync_status === 'failed' && <div className="note bad row between"><span>The folder is not up to date. {plain(d.jobError?.last_error)} {d.jobError?.status === 'queued' ? 'The system will try again by itself.' : ''} No document was lost.</span>{can['tender.edit'] && <button disabled={busy} onClick={() => run({ action: 'retry_sync' })}>Try again now</button>}</div>}
    {d.held.map((h: any) => <Held key={h.id} h={h} t={t} closed={closed} done={() => { setWait(true); return load(); }} />)}
    {conflicts.map((c: any) => <div key={c.id} className="note warn stack"><strong>{LABEL[c.field] ?? c.field}: two sources disagree</strong><span>Current value: {show(c, c.old_value)}</span><span>{c.filename ?? 'Excel register'}: {show(c, c.new_value)}</span>{c.quote && <blockquote>“{c.quote}”</blockquote>}{can['tender.edit'] && !closed && <div className="row"><button disabled={busy} onClick={() => run({ action: 'resolve_change', changeId: c.id, accept: false })}>Keep the current value</button><button disabled={busy} onClick={() => run({ action: 'resolve_change', changeId: c.id, accept: true })}>Use the new value</button></div>}</div>)}
    <div className="cols">
      <div className="stack" style={{ gap: 20 }}>
        {d.addenda.filter((x: any) => !x.reviewed_at).map((x: any) => <Addendum key={x.id} x={x} d={d} run={run} busy={busy} closed={closed} />)}
        <Next d={d} run={run} busy={busy} />
        <div className="tabs" role="tablist">{tabs.map((x) => { const k = x.split(' (')[0]; return <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{x}</button>; })}</div>
        {tab === 'Overview' && <Overview d={d} run={run} busy={busy} portfolios={portfolios} closed={closed} />}
        {tab === 'Requirements' && <Requirements d={d} run={run} busy={busy} closed={closed} />}
        {tab === 'Documents' && d.addenda.filter((x: any) => x.reviewed_at).map((x: any) => <Addendum key={x.id} x={x} d={d} run={run} busy={busy} closed={closed} />)}
        {tab === 'Documents' && <section className="card">{can['tender.create'] && !closed && <Upload tenderId={t.id} text="Add documents or an addendum to this tender" onDone={() => { setWait(true); load(); }} />}
          {docs.length ? <ul className="list">{docs.map((x: any) => <li key={x.id} className="row between"><div className="stack" style={{ gap: 2 }}><a href={`/api/documents/${x.id}`}>{x.filename}</a><span className="small soft">{x.kind}, version {x.version}, {Math.max(1, Math.round(x.size / 1024))} KB</span>{x.parse_error && <span className="small">{x.parse_error}</span>}</div>{t.folder_name && <span className={`tag ${x.sp_status === 'synced' ? 'good' : 'warn'}`}>{x.sp_status === 'synced' ? 'In folder' : 'Not in folder yet'}</span>}</li>)}</ul> : <p className="soft">No documents yet.</p>}
          {can['tender.edit'] && !closed && <label className="check"><input type="checkbox" checked={t.documents_complete} disabled={busy} onChange={(e) => run({ action: 'documents_complete', value: e.target.checked })} />All tender documents have been received</label>}</section>}
        {tab === 'Folder' && <Folder tenderId={t.id} stamp={`${t.folder_path}|${t.sync_status}|${docs.filter((x: any) => x.sp_status === 'synced').length}`} />}
        {tab === 'Ask' && <Chat tenderId={t.id} isAi={isAi} suggestions={['What are the biggest risks in this tender?', 'What mandatory documents are missing?', 'What has changed since the original tender was received?', `Why is the recommendation ${t.recommendation ?? 'what it is'}?`]} />}
        {tab === 'History' && <section className="card">{history.pager}<ul className="list">{history.shown.map((a: any) => <li key={a.id}><div className="row between"><strong>{a.action}</strong><span className="small soft">{a.actor}, {when(a.at)}</span></div>{Object.entries(a.detail).filter(([, v]) => v !== null && v !== undefined && String(v) !== '').map(([k, v]) => <div key={k} className="small soft" style={{ overflowWrap: 'anywhere' }}>{k}: {k === 'provider' ? plain(String(v)) : Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v)}</div>)}</li>)}</ul></section>}
      </div>
      <Side d={d} run={run} busy={busy} closed={closed} openFolder={() => setTab('Folder')} />
    </div>
  </>;
}

/** The one thing to do now. */
function Next({ d, run, busy }: { d: any; run: Run; busy: boolean }) {
  const t = d.tender, can = d.permissions, [comments, setComments] = useState(''), [out, setOut] = useState('won');
  const text = (label: string) => <label>{label}<textarea value={comments} onChange={(e) => setComments(e.target.value)} /></label>;
  const go = (a: object) => run({ ...a, comments }).then((ok) => { if (ok) setComments(''); });
  const waitFor = (who: string) => <p className="soft">Waiting for {who}.</p>;
  const failed = d.requirements.filter((r: any) => r.mandatory && r.status === 'not_met');
  let title = '', body: React.ReactNode = null;
  switch (t.stage) {
    case 'identified': title = d.analystPaused ? 'The first assessment is waiting' : 'The first assessment is running'; body = d.analystPaused ? <p className="soft">The Go / No-Go Analyst is paused, or the AI budget of this month is used up. An administrator can change this. Nothing is lost.</p> : d.jobError?.status === 'failed' ? <><p className="note bad">The assessment failed: {plain(d.jobError.last_error)}</p>{can['tender.edit'] && <button style={{ justifySelf: 'start' }} disabled={busy} onClick={() => run({ action: 'reassess' })}>Try again</button>}</> : <><Progress title={t.title} w={{ at: 'assessing', seconds: d.seconds, usual: d.usual, note: d.jobError?.last_error ?? null, paused: false }} /><p className="soft">You can leave this page. The work goes on.</p></>; break;
    case 'pursuit': {
      const last = d.decisions.at(-1);
      title = 'Should we pursue this tender?';
      body = <>{last?.decision === 'more_info' && <p className="note">{last.person} asked for more information: {last.comments}</p>}{d.decide.pursuit ? <><StandIn name={d.decide.pursuit.instead} />{text('Comments (needed for Decline and More information)')}<div className="row"><button className="main" disabled={busy} onClick={() => go({ action: 'pursuit', decision: 'pursue' })}>Pursue</button><button disabled={busy} onClick={() => go({ action: 'pursuit', decision: 'more_info' })}>Ask for more information</button><button className="danger" disabled={busy} onClick={() => go({ action: 'pursuit', decision: 'decline' })}>Decline</button></div><p className="small soft">This starts the preparation. The formal Go / No-Go decision comes later.</p></> : waitFor(`the Portfolio Leader${t.portfolio ? ` for ${t.portfolio}` : ''}`)}</>; break;
    }
    case 'administration': {
      const steps: [boolean, string, React.ReactNode?][] = [
        [!!t.closing_at, 'Closing date is known'],
        [!!t.responsible_id, 'Responsible person is chosen', <select key="p" aria-label="Responsible person" style={{ width: 'auto' }} value={t.responsible_id ?? ''} disabled={busy} onChange={(e) => run({ action: 'assign', userId: e.target.value || null })}><option value="">Choose…</option>{d.users.map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>],
        [!!t.folder_name, 'Tender folder is created', !t.folder_name && <button key="f" disabled={busy} onClick={() => run({ action: 'create_folder' })}>Create folder</button>],
        [t.documents_complete, t.documents_complete ? 'All documents are received' : 'All documents are received (optional, set it under Documents)'],
      ];
      title = 'Prepare the Go / No-Go review';
      body = can['tender.edit'] ? <><ul className="list">{steps.map(([ok, l, c], i) => <li key={i} className="row between"><span><span className={`tag ${ok ? 'good' : 'warn'}`}>{ok ? 'Done' : 'To do'}</span> {l}</span>{c}</li>)}</ul><button className="main" style={{ justifySelf: 'start' }} disabled={busy} onClick={() => run({ action: 'request_formal' })}>Send to Go / No-Go review</button></> : waitFor('the Tender Coordinator'); break;
    }
    case 'go_no_go':
      title = t.formal_decision === 'hold' ? 'On hold: Go or No-Go?' : 'Formal decision: Go or No-Go?';
      body = <>{failed.length > 0 && <p className="note bad">Go is not possible. We do not meet: {failed.map((r: any) => r.text).join(' ')}</p>}{d.decide.formal ? <><StandIn name={d.decide.formal.instead} />{text('Reason for the decision')}<div className="row"><button className="main" disabled={busy || failed.length > 0} onClick={() => go({ action: 'formal', decision: 'go' })}>Go</button><button disabled={busy} onClick={() => go({ action: 'formal', decision: 'hold' })}>Hold</button><button className="danger" disabled={busy} onClick={() => go({ action: 'formal', decision: 'no_go' })}>No-Go</button></div></> : waitFor('an authorised person to decide')}</>; break;
    case 'proposal': {
      const must = d.requirements.filter((r: any) => r.mandatory), done = must.filter((r: any) => r.status === 'met' && r.response).length;
      title = 'Prepare the proposal';
      body = <><p>{done} of {must.length} mandatory requirements are finished. Complete them under Requirements.</p>{can['proposal.edit'] && <button className="main" style={{ justifySelf: 'start' }} disabled={busy || done < must.length} onClick={() => run({ action: 'compliance_review' })}>Confirm the final compliance review</button>}</>; break;
    }
    case 'submission': {
      const sent = d.documents.filter((x: any) => !['assessment', 'approval', 'handover', 'addendum', 'correspondence'].includes(x.kind));
      title = 'Record the submission';
      body = can['submission.record'] ? <form className="stack" style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget), at = String(f.get('at') ?? ''); run({ action: 'submit', submittedAt: (at ? new Date(at) : new Date()).toISOString(), method: f.get('method'), confirmation: f.get('confirmation'), documentIds: f.getAll('doc') }); }}>
        <p className="soft">Submit the tender yourself first. This app never sends it.</p>
        <label>How was it submitted?<span className="one"><input name="method" required maxLength={300} autoComplete="off" placeholder="For example: council portal, receipt REC-1024" /><button className="main" disabled={busy}>Record submission</button></span></label>
        <details><summary>Add details (optional)</summary><div className="form" style={{ marginTop: 14 }}><label>Submitted at (empty means now)<input name="at" type="datetime-local" /></label><label>Confirmation number<input name="confirmation" /></label>
          {sent.length > 0 && <fieldset className="wide stack" style={{ border: 0, padding: 0, margin: 0 }}><legend style={{ fontWeight: 600, marginBottom: 8 }}>Which documents were submitted?</legend>{sent.map((x: any) => <label key={x.id} className="check"><input type="checkbox" name="doc" value={x.id} />{x.filename}</label>)}</fieldset>}</div></details></form> : waitFor('the Tender Coordinator'); break;
    }
    case 'awaiting':
      title = 'Waiting for the client'; 
      body = <>{d.submission && <p>Submitted {when(d.submission.submitted_at)} by {d.submission.person}. Method: {d.submission.method}.{d.submission.confirmation && ` Confirmation number: ${d.submission.confirmation}.`}</p>}{can['outcome.record'] && <form className="form" onSubmit={(e) => { e.preventDefault(); run({ action: 'outcome', outcome: out, ...formData(e.currentTarget) }); }}><label>Result<select value={out} onChange={(e) => setOut(e.target.value)}><option value="won">Won</option><option value="lost">Lost</option><option value="withdrawn">Withdrawn</option></select></label><label className="wide">Client feedback<textarea name="feedback" /></label>{out !== 'won' && <label className="wide">Reasons<textarea name="reasons" required /></label>}{out === 'lost' && <label className="wide">Lessons learned<textarea name="lessons" required /></label>}<div className="wide"><button className="main" disabled={busy}>Record result</button></div></form>}</>; break;
    default:
      title = `This tender is closed: ${END[t.stage]}`;
      body = d.outcome ? <dl>{[['Feedback', d.outcome.feedback], ['Reasons', d.outcome.reasons], ['Lessons learned', d.outcome.lessons]].filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : <p>{d.decisions.at(-1)?.comments}</p>;
      if (t.stage === 'won') body = <>{body}<p>The project handover is ready to download or send.</p></>;
  }
  return <section className="card now"><h2>{title}</h2>{body}</section>;
}

function Overview({ d, run, busy, portfolios, closed }: { d: any; run: Run; busy: boolean; portfolios: string[]; closed: boolean }) {
  const t = d.tender, a = d.assessment, [edit, setEdit] = useState(false);
  const fields = ['title', 'reference', 'client', 'closing', 'publication_date', 'location', 'project_type', 'portfolio', 'scope', 'submission_instructions'];
  const value = (f: string) => (f === 'closing' ? fmtClosing(t) : t[f]);
  const editor = d.permissions['tender.edit'] && !closed;
  const lists: [string, string][] = [['deliverables', 'Deliverables'], ['evaluation', 'Evaluation criteria'], ['qualifications', 'Qualifications and experience'], ['insurance', 'Insurance'], ['risks', 'Contract terms to watch']];
  return <>
    {a && <section className="card"><div className="row between"><h2>Assessment</h2><span className="row"><span className="small soft">Made by: {plain(a.provider)}</span><a className="btn" href={`/tenders/${t.id}/brief`}>Decision brief</a></span></div>
      <div className="row"><span className="score">{a.score ?? '–'}</span><span className={`tag big ${recTone(a.recommendation)}`} >{a.recommendation}</span></div>{a.score !== null && <span className="bar wide-bar" aria-hidden="true"><span style={{ width: `${a.score}%` }} /></span>}<p>{a.explanation}</p>
      {a.gaps.length > 0 && <div><h3>Gaps</h3><ul>{a.gaps.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></div>}{a.actions.length > 0 && <div><h3>What to do</h3><ul>{a.actions.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></div>}{a.risks.length > 0 && <div><h3>Risks</h3><ul>{a.risks.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></div>}
      <details><summary>How the score is calculated</summary><div className="scroll" tabIndex={0}><table><thead><tr><th scope="col">Criterion</th><th scope="col">Score</th><th scope="col">Weight</th><th scope="col">Reason</th></tr></thead><tbody>{a.criteria.map((c: any) => <tr key={c.key}><td>{c.label}</td><td className="num">{c.score ?? 'Not judged'}{c.score !== null && <span className="bar" aria-hidden="true"><span style={{ width: `${c.score}%` }} /></span>}</td><td className="num">{c.weight}</td><td>{c.reason}{c.evidence && <blockquote>{c.evidence}</blockquote>}</td></tr>)}</tbody></table></div></details>
      <p className="small soft">This is advice. A person makes the decision.</p></section>}
    {a && <PathToGo tenderId={t.id} stamp={`${a.id}|${d.requirements.map((r: any) => r.status).join()}|${t.closing_at}`} />}
    <section className="card"><div className="row between"><h2>Details</h2>{editor && !edit && <button onClick={() => setEdit(true)}>Edit</button>}</div>
      {edit ? <form className="form" onSubmit={async (e) => { e.preventDefault(); const f = formData(e.currentTarget), orig: any = { closing: localIn(t.closing_at, t.timezone ?? 'UTC', t.closing_has_time), timezone: t.timezone ?? '' }; const ch = Object.fromEntries(Object.entries(f).filter(([k, v]) => v !== (orig[k] ?? t[k] ?? '')).map(([k, v]) => [k, v || null])); if (!Object.keys(ch).length || (await run({ action: 'edit', fields: ch }))) setEdit(false); }}>
        {fields.map((f) => <label key={f} className={['title', 'scope', 'submission_instructions'].includes(f) ? 'wide' : ''}>{LABEL[f]}{f === 'scope' || f === 'submission_instructions' ? <textarea name={f} defaultValue={t[f] ?? ''} /> : f === 'portfolio' ? <select name={f} defaultValue={t[f] ?? ''}><option value="">Not set</option>{portfolios.map((p) => <option key={p}>{p}</option>)}</select> : <input name={f} defaultValue={f === 'closing' ? localIn(t.closing_at, t.timezone ?? 'UTC', t.closing_has_time) : t[f] ?? ''} placeholder={f === 'closing' ? '2027-01-20 14:00' : f === 'publication_date' ? '2027-01-01' : ''} />}</label>)}
        <label>Timezone<input name="timezone" defaultValue={t.timezone ?? ''} placeholder="Australia/Brisbane" /></label><div className="wide row"><button className="main" disabled={busy}>Save</button><button type="button" onClick={() => setEdit(false)}>Cancel</button></div></form>
        : <dl>{fields.map((f) => { const v = value(f), ok = t.confirmed_fields.includes(f), has = f === 'closing' ? !!t.closing_at : !!v; return <div key={f}><dt>{LABEL[f]}</dt><dd><div className="row between" style={{ alignItems: 'start' }}><span style={{ flex: '1 1 200px' }}>{has ? v : <span className="tag warn">Not stated</span>}{f === 'closing' && t.timezone_assumed && has && <span className="small soft"> Timezone is assumed.</span>}</span>{has && (ok ? <span className="tag good">Confirmed</span> : editor && <button className="link small" disabled={busy} onClick={() => run({ action: 'confirm', fields: [f] })} aria-label={`Confirm ${LABEL[f]}`}>Confirm</button>)}</div><Proof e={t.evidence[f]} /></dd></div>; })}</dl>}</section>
    {lists.some(([k]) => t.lists[k]?.length) && <section className="card">{lists.filter(([k]) => t.lists[k]?.length).map(([k, l]) => <div key={k} className="stack"><h2>{l}</h2><ul className="list">{t.lists[k].map((x: any, i: number) => <li key={i}>{x.text}{x.now && <div className="row small"><span className="tag warn">Changed by an addendum</span><span>Now: <strong>{x.now.after}</strong></span></div>}<Proof e={x} /></li>)}</ul></div>)}</section>}
  </>;
}

function Requirements({ d, run, busy, closed }: { d: any; run: Run; busy: boolean; closed: boolean }) {
  const [open, setOpen] = useState(''), editor = d.permissions['proposal.edit'] && !closed;
  const { shown, pager } = usePages(d.requirements as any[], { size: 10, noun: 'requirements', label: (r) => (r.mandatory ? 'mandatory' : 'optional') });
  return <section className="card"><div className="row between"><h2>Compliance matrix</h2>{d.requirements.length > 0 && <a className="btn" href={`/api/tenders/${d.tender.id}/compliance`}>Download as Excel</a>}</div>
    {!d.requirements.length && <p className="soft">No requirements were found yet. Add the tender documents to fill this list.</p>}
    {pager}<ul className="list">{shown.map((r: any) => <li key={r.id} className="stack"><div className="row between" style={{ alignItems: 'start' }}><span style={{ flex: '1 1 260px' }}>{r.text}</span><span className="row">{r.mandatory && <span className="tag">Mandatory</span>}<span className={`tag ${REQ[r.status][1]}`}>{REQ[r.status][0]}</span></span></div>
      {r.rationale && <span className="small soft">{r.decided_by_name ? `${r.decided_by_name}: ` : ''}{r.rationale}</span>}{r.response && <span className="small">Our response: {r.response}</span>}{r.owner && <span className="small soft">Owner: {r.owner}</span>}<Proof e={{ quote: r.quote, page: r.page, documentId: r.document_id, filename: r.filename }} />
      {editor && (open !== r.id ? <button className="link small" style={{ justifySelf: 'start' }} onClick={() => setOpen(r.id)} aria-label={`Update: ${r.text}`}>Update</button> : <form className="form" onSubmit={async (e) => { e.preventDefault(); const f = formData(e.currentTarget); if (await run({ action: 'requirement', requirementId: r.id, status: f.status, reason: f.reason, response: f.response, ownerId: f.ownerId || null })) setOpen(''); }}>
        <label>Do we meet it?<select name="status" defaultValue={r.status}>{Object.entries(REQ).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label><label>Owner<select name="ownerId" defaultValue={r.owner_id ?? ''}><option value="">Nobody</option>{d.users.map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        <label className="wide">Reason (needed when you change the status)<input name="reason" /></label><label className="wide">Our response in the proposal<textarea name="response" defaultValue={r.response ?? ''} /></label><div className="wide row"><button className="main" disabled={busy}>Save</button><button type="button" onClick={() => setOpen('')}>Cancel</button></div></form>)}</li>)}</ul>
    {d.replaced.length > 0 && <details><summary>Replaced by an addendum ({d.replaced.length})</summary><ul>{d.replaced.map((r: any) => <li key={r.id}><span className="was">{r.text}</span><div className="small soft">{d.addenda.find((x: any) => x.id === r.replaced_addendum)?.filename}, confirmed by {r.replaced_by_name}</div></li>)}</ul></details>}</section>;
}

function Side({ d, run, busy, closed, openFolder }: { d: any; run: Run; busy: boolean; closed: boolean; openFolder: () => void }) {
  const t = d.tender, can = d.permissions, who = d.users.find((u: any) => u.id === t.responsible_id), [withdraw, setWithdraw] = useState(false);
  return <aside className="stack" style={{ gap: 20 }}>
    <section className="card"><h2>Responsible person</h2>{can['tender.edit'] && !closed ? <select aria-label="Change the responsible person" value={t.responsible_id ?? ''} disabled={busy} onChange={(e) => run({ action: 'assign', userId: e.target.value || null })}><option value="">Nobody</option>{d.users.map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}</select> : <p>{who?.name ?? 'Nobody yet'}</p>}</section>
    <BidCost d={d} run={run} busy={busy} closed={closed} />
    <section className="card"><h2>Folder</h2>{t.folder_path ? <p className="small" style={{ overflowWrap: 'anywhere' }}>{t.folder_path}</p> : <p className="soft">{t.folder_name ? 'Not created yet.' : 'Created during the preparation.'}</p>}{t.folder_name && <span className={`tag ${t.sync_status === 'synced' ? 'good' : t.sync_status === 'failed' ? 'bad' : 'warn'}`} style={{ justifySelf: 'start' }}>{{ synced: 'Up to date', failed: 'Failed', pending: 'Updating', none: 'Not started' }[t.sync_status as string]}</span>}{t.folder_path && <button style={{ justifySelf: 'start' }} onClick={openFolder}>Open folder</button>}<span className="small soft">Simulated SharePoint. Nothing is sent to Microsoft.</span></section>
    {d.decisions.length > 0 && <section className="card"><h2>Decisions</h2><ul className="list">{d.decisions.map((x: any) => <li key={x.id}><strong>{x.kind === 'formal' ? 'Formal' : 'Pursuit'}: {DEC[x.decision]}</strong><div className="small soft">{x.person}{x.instead_of && ` for ${x.instead_of}`}, {when(x.created_at)}</div>{x.comments && <div className="small">{x.comments}</div>}</li>)}</ul></section>}
    {d.packages.map((p: any) => <section className="card" key={p.id}><h2>{p.kind === 'proposal' ? 'Proposal handover' : 'Project handover'}</h2>{p.kind === 'proposal' && <><h3>Internal deadlines</h3><ul className="list small">{p.content.internalDeadlines.map((x: any) => <li key={x.task}>{x.task}<div className="soft">{when(x.due)}</div></li>)}</ul><details><summary>Checklist ({p.content.checklist.length})</summary><ul>{p.content.checklist.map((x: string, i: number) => <li key={i} className="small">{x}</li>)}</ul></details></>}
      <a className="btn" style={{ justifySelf: 'start' }} download={`${t.code} ${p.kind} handover.json`} href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(p.content, null, 2))}`}>Download package</a>
      {p.delivery_status === 'sent' ? <p className="small">Delivered to {p.kind === 'proposal' ? 'the proposal application' : 'WorkflowMax'} (simulated). Number: {p.delivery_ref}</p> : can['tender.edit'] && <button style={{ justifySelf: 'start' }} disabled={busy || p.delivery_status === 'pending'} onClick={() => run({ action: 'send_handover', kind: p.kind })}>{p.delivery_status === 'pending' ? 'Sending…' : `Send to ${p.kind === 'proposal' ? 'the proposal application' : 'WorkflowMax'} (simulated)`}</button>}</section>)}
    {can['tender.edit'] && <section className="card"><label className="check"><input type="checkbox" checked={t.confidential} disabled={busy} onChange={(e) => run({ action: 'confidential', value: e.target.checked })} />Confidential</label>{!closed && <button disabled={busy} style={{ justifySelf: 'start' }} onClick={() => run({ action: 'reassess' })}>Assess again</button>}
      {!closed && can['outcome.record'] && (withdraw ? <form className="stack" onSubmit={(e) => { e.preventDefault(); run({ action: 'outcome', outcome: 'withdrawn', reasons: formData(e.currentTarget).reasons }); }}><label>Why do we withdraw?<textarea name="reasons" required /></label><div className="row"><button className="danger" disabled={busy}>Withdraw tender</button><button type="button" onClick={() => setWithdraw(false)}>Cancel</button></div></form> : <button className="danger" style={{ justifySelf: 'start' }} onClick={() => setWithdraw(true)}>Withdraw…</button>)}</section>}
  </aside>;
}
