import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { act, http, reset, tenderBy, upload } from './helpers';
import * as agent from '@/app/api/agents/[id]/route';
import * as voice from '@/app/api/assistant/voice/route';
import { pool, q } from '@/lib/db';
import { eml, tenderText } from '@/lib/samples';

function wav(seconds: number, rate = 16_000) {
  const b = Buffer.alloc(44 + Math.round(seconds * rate) * 2, 1);
  b.write('RIFF', 0); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(b.length - 44, 40);
  return b;
}
const say = (who: string | null, raw: Buffer, headers?: Record<string, string>) => http(who, voice.POST, { raw, headers });
let said = '', status = 200, calls: any[] = [];
const server = createServer((req, res) => { let b = ''; req.on('data', (x) => (b += x)); req.on('end', () => { calls.push(JSON.parse(b)); res.statusCode = status; res.end(JSON.stringify(status === 200 ? { candidates: [{ content: { parts: [{ text: said }] } }] } : { error: { message: 'x' } })); }); });
const ai = (on: boolean) => { if (on) { process.env.GEMINI_API_KEY = 'test'; process.env.GEMINI_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; } else { delete process.env.GEMINI_API_KEY; delete process.env.GEMINI_BASE_URL; } };
beforeAll(async () => { await new Promise<void>((r) => server.listen(0, r)); });
beforeEach(async () => { ai(false); await reset(); calls = []; said = 'Which tenders close this week?'; status = 200; });
afterAll(async () => { ai(false); server.close(); await pool().end(); });

describe('a spoken question', () => {
  it('becomes text, and neither the sound nor the words are kept', async () => {
    ai(true);
    const sound = wav(2), r = await say('pm', sound);
    expect(r).toMatchObject({ status: 200, data: { text: 'Which tenders close this week?' } });
    expect(calls[0].contents[0].parts[0].inlineData).toEqual({ mimeType: 'audio/wav', data: sound.toString('base64') });
    const [run] = await q('select * from agent_runs');
    expect(run).toMatchObject({ agent: 'assistant', status: 'done', label: 'A spoken question', summary: 'Wrote down 2 seconds of speech.' });
    expect(JSON.stringify([run, await q('select * from audit_log')])).not.toContain('close this week');
  });
  it('sends only the names of tenders that the person may see', async () => {
    await upload({ 'a.eml': eml('Tender', tenderText({ title: 'Quiet Harbour Study', ref: 'QH-1', client: 'Silver Council', close: '20 March 2031', today: '1 March 2031', location: 'Queensland', type: 'Water', scope: 'Study.', deliverables: ['Report'], must: [], evaluation: ['Price 100%'], submit: 'Portal.' })) });
    await act('coordinator', (await tenderBy('QH-1')).id, { action: 'confidential', value: true });
    ai(true); await say('pm', wav(1)); await say('admin', wav(1));
    const prompt = calls.map((c) => c.contents[0].parts[1].text);
    expect(prompt[0]).not.toContain('Quiet Harbour'); expect(prompt[1]).toContain('Quiet Harbour Study');
  });
  it('is refused when it is not a usable recording', async () => {
    ai(true);
    expect((await say(null, wav(1))).status).toBe(401);
    expect((await say('pm', wav(1), { origin: 'https://evil.example', 'x-forwarded-host': 'localhost:3100' })).status).toBe(403);
    for (const [b, m] of [[wav(63), /under 60 seconds/], [wav(0.2), /too short/], [Buffer.from('hello'), /not a recording/], [wav(1, 44_100), /not a recording/]] as [Buffer, RegExp][]) { const r = await say('pm', b); expect(r.status).toBe(400); expect(r.data.error.message).toMatch(m); }
    expect(calls).toHaveLength(0);
  });
  it('explains silence, a broken AI service, a paused agent and missing AI', async () => {
    let r = await say('pm', wav(1)); expect(r.status).toBe(409); expect(r.data.error.message).toMatch(/needs AI/);
    ai(true); said = '[no speech]'; r = await say('pm', wav(1)); expect(r.status).toBe(400); expect(r.data.error.message).toMatch(/No question was heard/);
    status = 402; r = await say('pm', wav(1)); expect(r.status).toBe(503); expect(r.data.error.message).toMatch(/type your question/);
    await http('admin', agent.POST, { id: 'assistant', json: { action: 'switch', enabled: false } });
    r = await say('pm', wav(1)); expect(r.status).toBe(409); expect(r.data.error.message).toMatch(/paused/);
  });
});
