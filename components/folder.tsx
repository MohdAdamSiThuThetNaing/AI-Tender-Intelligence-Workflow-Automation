'use client';
import { useCallback, useEffect, useState } from 'react';
import { Fail, send } from './ui';

type Node = { name: string; folder: boolean; size: number; modifiedAt: string; documentId?: string; children?: Node[] };
const size = (n: number) => (n < 1024 ? `${n} bytes` : `${Math.round(n / 1024)} KB`);
const count = (n: number) => (n ? `${n} item${n === 1 ? '' : 's'}` : 'Empty');
const Icon = ({ folder }: { folder: boolean }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true"><path d={folder ? 'M3 6h6l2 2h10v11H3z' : 'M6 3h8l4 4v14H6zM14 3v4h4'} /></svg>;

const Tree = ({ items }: { items: Node[] }) => <ul className="tree">{items.map((x) => <li key={x.name}>
  {x.folder ? <details open><summary><Icon folder /><span>{x.name}</span><span className="small soft">{count(x.children?.length ?? 0)}</span></summary>{!!x.children?.length && <Tree items={x.children} />}</details>
    : <div className="leaf"><Icon folder={false} />{x.documentId ? <a href={`/api/documents/${x.documentId}`}>{x.name}</a> : <span>{x.name}</span>}<span className="small soft">{size(x.size)}</span></div>}</li>)}</ul>;

/** The real content of the tender folder in the document library. "stamp" changes when the folder may have changed. */
export function Folder({ tenderId, stamp }: { tenderId: string; stamp: string }) {
  const [d, setD] = useState<{ path: string | null; provider: string; items: Node[] } | null>(null), [err, setErr] = useState('');
  const load = useCallback(() => send(`/api/tenders/${tenderId}/folder`, undefined, 'GET').then((x) => { setD(x); setErr(''); }, (e) => setErr(e.message)), [tenderId]);
  useEffect(() => { load(); }, [load, stamp]);
  // The library, the stage folder and the tender folder become the first levels of the tree.
  const whole = d?.path ? d.path.split('/').reduceRight<Node[]>((children, name) => [{ name, folder: true, size: 0, modifiedAt: '', children }], d.items) : [];
  return <section className="card"><div className="row between"><h2>Folder structure</h2><button onClick={load}>Refresh</button></div>
    <Fail text={err} />{!err && (!d ? <p className="soft">Reading the folder…</p> : d.path ? <Tree items={whole} /> : <p className="soft">The folder is not created yet. The Tender Coordinator creates it during the preparation.</p>)}
    {d && <p className="small soft">Read from: {d.provider}. Nothing is sent to Microsoft.</p>}</section>;
}
