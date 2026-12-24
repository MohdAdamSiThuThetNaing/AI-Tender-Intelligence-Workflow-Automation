'use client';
import { useState } from 'react';
import { send } from './ui';
type Meta = { CRITERIA: Record<string, string>; PERMISSIONS: Record<string, string>; ROLES: [string, string][] };
const LISTS: [string, string][] = [['portfolios', 'Portfolios'], ['services', 'Services'], ['certifications', 'Certifications'], ['insurance', 'Insurance'], ['personnel', 'People and expertise'], ['projects', 'Past projects'], ['regions', 'Regions']];
const FOLDERS: [string, string][] = [['library', 'Library'], ['nameTemplate', 'Folder name'], ['goNoGo', 'Go / No-Go folder'], ['active', 'Active proposals folder'], ['won', 'Won folder'], ['lost', 'Lost folder'], ['declined', 'Declined folder'], ['withdrawn', 'Withdrawn folder']];
const Lines = ({ label, value, on }: { label: string; value: string[]; on: (v: string[]) => void }) => <label>{label}<textarea defaultValue={value.join('\n')} onChange={(e) => on(e.target.value.split('\n').map((x) => x.trim()).filter(Boolean))} /></label>;

export function SettingsForm({ initial, meta }: { initial: any; meta: Meta }) {
  const [s, setS] = useState(initial), [msg, setMsg] = useState<Record<string, string>>({});
  const set = (k: string, patch: object) => setS((x: any) => ({ ...x, [k]: { ...x[k], ...patch } }));
  const save = (k: string) => send('/api/settings', { key: k, value: s[k] }, 'PUT').then(() => setMsg({ [k]: 'Saved.' }), (e) => setMsg({ [k]: e.message }));
  const Save = ({ k }: { k: string }) => <div className="row"><button className="main" onClick={() => save(k)}>Save</button><span role="status">{msg[k]}</span></div>;
  const num = (v: string) => (v === '' ? 0 : Number(v));
  return <>
    <section className="card"><h2>Company profile</h2><p className="soft">Tenders are compared with this profile. Write one item on each line.</p><div className="form">
      <label className="wide">Company<input value={s.profile.company} onChange={(e) => set('profile', { company: e.target.value })} /></label>{LISTS.map(([k, l]) => <Lines key={k} label={l} value={s.profile[k]} on={(v) => set('profile', { [k]: v })} />)}
      <label className="wide">What we do not do or hold<textarea value={s.profile.notes} onChange={(e) => set('profile', { notes: e.target.value })} /></label></div><Save k="profile" /></section>
    <section className="card"><h2>Scoring</h2><p className="soft">A weight of 0 removes a criterion. A failed mandatory requirement always gives No-Go, whatever the score.</p><div className="form">
      {Object.entries(meta.CRITERIA).map(([k, l]) => <label key={k}>{l}<input type="number" min={0} max={100} value={s.scoring.weights[k]} onChange={(e) => set('scoring', { weights: { ...s.scoring.weights, [k]: num(e.target.value) } })} /></label>)}
      {[['goAt', 'Go starts at'], ['holdAt', 'Hold starts at'], ['comfortableDays', 'Comfortable days before closing']].map(([k, l]) => <label key={k}>{l}<input type="number" value={s.scoring[k]} onChange={(e) => set('scoring', { [k]: num(e.target.value) })} /></label>)}</div><Save k="scoring" /></section>
    <section className="card"><h2>Who can do what</h2><div className="scroll" tabIndex={0} aria-label="Permissions"><table><thead><tr><th scope="col">Action</th>{meta.ROLES.map(([r, l]) => <th key={r} scope="col">{l}</th>)}</tr></thead><tbody>{Object.entries(meta.PERMISSIONS).map(([p, l]) => <tr key={p}><td>{l}</td>{meta.ROLES.map(([r, rl]) => <td key={r}><input type="checkbox" aria-label={`${l}: ${rl}`} checked={s.permissions[p].includes(r)} onChange={(e) => set('permissions', { [p]: e.target.checked ? [...s.permissions[p], r] : s.permissions[p].filter((x: string) => x !== r) })} /></td>)}</tr>)}</tbody></table></div><Save k="permissions" /></section>
    <section className="card"><h2>Folders</h2><p className="soft">For the folder name you can use {'{code}'}, {'{client}'}, {'{title}'} and {'{reference}'}. Folders that already exist keep their name.</p><div className="form">{FOLDERS.map(([k, l]) => <label key={k}>{l}<input value={s.folders[k]} onChange={(e) => set('folders', { [k]: e.target.value })} /></label>)}
      <Lines label="Subfolders during Go / No-Go" value={s.folders.reviewSubfolders} on={(v) => set('folders', { reviewSubfolders: v })} /><Lines label="Subfolders for active proposals" value={s.folders.activeSubfolders} on={(v) => set('folders', { activeSubfolders: v })} /></div><Save k="folders" /></section>
    <section className="card"><h2>General</h2><div className="form"><label>Default timezone<input value={s.general.defaultTimezone} onChange={(e) => set('general', { defaultTimezone: e.target.value })} /></label></div>
      <label className="check"><input type="checkbox" checked={s.general.simulateOutage} onChange={(e) => set('general', { simulateOutage: e.target.checked })} />Simulate a SharePoint outage (for the demonstration)</label><Save k="general" /></section>
  </>;
}
