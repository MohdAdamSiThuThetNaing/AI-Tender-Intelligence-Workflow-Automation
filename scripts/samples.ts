import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildSamples } from '../lib/samples';
await mkdir('samples', { recursive: true });
for (const [name, content] of Object.entries(await buildSamples())) { await writeFile(join('samples', name), content); console.log('samples/' + name); }
