import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { SharePointProvider } from './types';

const root = () => resolve(/* turbopackIgnore: true */ process.cwd(), process.env.SHAREPOINT_SIM_DIR || '.data/sharepoint');
const abs = (p: string) => {
  const full = resolve(root(), p.replace(/^\/+/, ''));
  if (full !== root() && !full.startsWith(root() + sep)) throw new Error('Path is outside the library.');
  return full;
};
const has = (p: string) => access(p).then(() => true, () => false);
const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');
/** Old versions and metadata live in a hidden folder beside the files, so they move together with the tender folder. */
const hidden = (file: string) => join(dirname(file), '.versions');

/** A local folder that behaves like a SharePoint library. It is a simulation: nothing reaches Microsoft. */
export function simulated(outage: boolean): SharePointProvider {
  const online = () => { if (outage) throw new Error('SharePoint could not be reached (simulated outage).'); };
  return {
    name: 'Simulated SharePoint (local folder)', simulated: true,
    async sites() { online(); return [{ site: 'Simulated site', libraries: ['Proposals'] }]; },
    async exists(p) { online(); return has(abs(p)); },
    async list(p) {
      online();
      if (!(await has(abs(p)))) return [];
      const names = (await readdir(abs(p))).filter((n) => !n.startsWith('.'));
      return Promise.all(names.map(async (name) => { const s = await stat(join(abs(p), name)); return { name, path: `${p}/${name}`, folder: s.isDirectory(), size: s.size, modifiedAt: s.mtime.toISOString() }; }));
    },
    async ensureFolder(p) { online(); if (await has(abs(p))) return 'exists'; await mkdir(abs(p), { recursive: true }); return 'created'; },
    async upload(p, content, meta) {
      online();
      const file = abs(p);
      await mkdir(hidden(file), { recursive: true });
      const name = file.split(sep).pop()!;
      let result: 'created' | 'unchanged' | 'new_version' = 'created';
      if (await has(file)) {
        const old = await readFile(file);
        if (hash(old) === hash(content)) return { path: p, result: 'unchanged' };
        await writeFile(join(hidden(file), `${hash(old).slice(0, 12)}-${name}`), old);
        result = 'new_version';
      }
      // Write to a temporary file first. An interrupted upload can never leave half a document behind.
      const tmp = join(hidden(file), `.upload-${randomUUID()}`);
      await writeFile(tmp, content);
      await rename(tmp, file);
      await writeFile(join(hidden(file), `${name}.json`), JSON.stringify(meta, null, 2));
      return { path: p, result };
    },
    async download(p) { online(); return readFile(abs(p)); },
    async move(from, to) {
      online();
      const [a, b] = [await has(abs(from)), await has(abs(to))];
      if (!a && b) return 'already_moved';
      if (!a) throw new Error(`Folder not found: ${from}`);
      if (b) throw new Error(`A folder already exists at ${to}. Rename one of them, then retry.`);
      await mkdir(dirname(abs(to)), { recursive: true });
      await rename(abs(from), abs(to));
      return 'moved';
    },
  };
}
