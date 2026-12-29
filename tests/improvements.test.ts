import { createServer } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { act, get, http, reset, tenderBy, upload } from './helpers';
import * as calendarRoute from '@/app/api/calendar/route';
import * as cover from '@/app/api/cover/route';
import * as coverEnd from '@/app/api/cover/[id]/route';
import * as settings from '@/app/api/settings/route';
import * as list from '@/app/api/tenders/route';
import { bidCost } from '@/lib/bid';
import { ics } from '@/lib/calendar';
import { localDay } from '@/lib/auth';
import { pool, q } from '@/lib/db';
import { outlookLink } from '@/lib/outlook';
import { progress } from '@/lib/progress';
import { checkReminders } from '@/lib/remind';
import { buildSamples } from '@/lib/samples';
import { DEFAULTS } from '@/lib/settings';
import { card } from '@/lib/teams';

let S: Record<string, Buffer>, id: string, users: any[];
const file = (n: string) => { const k = Object.keys(S).find((x) => x.startsWith(n))!; return { [k]: S[k] }; };
const who = (n: string) => users.find((u) => u.name.startsWith(n)).id;
const plus = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);
const ago = (h: number, x = id) => q(`update tenders set stage_since = now() - make_interval(hours => $2) where id = $1`, [x, h]);
beforeAll(async () => { await reset(); S = await buildSamples(); await upload(file('01')); id = (await tenderBy('RSC-2027-014')).id; users = (await get(id)).users; });
afterAll(() => pool().end());

describe('stand-in for a decision', () => {
  let today: string;
  const set = async (by: string, u: string, s: string, from: string, to: string) => http(by, cover.POST, { json: { userId: who(u), standInId: who(s), from, to } });
  it('gives the right only for the days, only for that role, and records both names', async () => {
    today = await localDay();
    expect((await act('pm', id, { action: 'pursuit', decision: 'pursue' })).status).toBe(403);
    expect((await set('pm', 'Lena', 'Pat', today, today)).status).toBe(403);           // not for somebody else
    expect((await set('leader', 'Lena', 'Lena', today, today)).status).toBe(400);
    expect((await set('leader', 'Lena', 'Pat', plus(today, 5), plus(today, 6))).status).toBe(200);
    expect((await act('pm', id, { action: 'pursuit', decision: 'pursue' })).status).toBe(403); // not yet
    expect((await set('leader', 'Lena', 'Pat', today, plus(today, 1))).status).toBe(200);
    expect((await set('leader', 'Lena', 'Remy', today, today)).status).toBe(400);       // one stand-in at a time
    expect((await set('admin', 'Pat', 'Remy', today, today)).status).toBe(400);          // the stand-in cannot be away too
    await q(`update tenders set portfolio = 'Strategy' where id = $1`, [id]);
    expect((await act('pm', id, { action: 'pursuit', decision: 'pursue' })).status).toBe(403); // Lena decides only for Water
    await q(`update tenders set portfolio = 'Water' where id = $1`, [id]);
    expect((await act('pm', id, { action: 'formal', decision: 'go', comments: 'x' })).status).toBe(403);
    expect((await get(id, 'pm')).decide).toEqual({ pursuit: { instead: 'Lena Leader' }, formal: null });
    expect((await act('pm', id, { action: 'pursuit', decision: 'more_info', comments: 'Which site?' })).status).toBe(200);
    expect((await get(id)).decisions.at(-1)).toMatchObject({ person: 'Pat Manager', instead_of: 'Lena Leader' });
  });
  it('opens confidential tenders to the stand-in and closes them when the cover ends', async () => {
    await q('update tenders set confidential = true where id = $1', [id]);
    expect((await http('pm', list.GET)).data.tenders?.length ?? (await http('pm', list.GET)).data.length).toBe(1);
    const a = (await q('select id from absences where from_date = $1', [today]))[0];
    expect((await http('pm', coverEnd.POST, { id: a.id, method: 'POST' })).status).toBe(403);
    expect((await http('leader', coverEnd.POST, { id: a.id, method: 'POST' })).status).toBe(200);
    expect((await get(id, 'pm')).tender).toBeUndefined();
    expect((await act('pm', id, { action: 'pursuit', decision: 'pursue' })).status).toBe(404);
    await q('update tenders set confidential = false where id = $1', [id]);
    expect((await act('leader', id, { action: 'pursuit', decision: 'pursue' })).status).toBe(200);
  });
});

describe('addendum', () => {
  it('shows what changed and stops the work until a person has read it', async () => {
    await upload(file('04'));
    const [x] = (await get(id)).addenda;
    expect(x.changes.find((c: any) => c.field === 'closing').old).toBeTruthy();
    expect(x.added.length).toBeGreaterThan(0); expect(x.after_go).toBe(false);
    await act('coordinator', id, { action: 'create_folder' }); await act('coordinator', id, { action: 'assign', userId: who('Cora') });
    const no = await act('coordinator', id, { action: 'request_formal' });
    expect(no.status).toBe(409); expect(no.data.error.message).toMatch(/addendum/i);
    expect((await act('pm', id, { action: 'review_addendum', addendumId: x.id })).status).toBe(403);
    expect((await act('coordinator', id, { action: 'review_addendum', addendumId: x.id })).status).toBe(200);
    expect((await act('coordinator', id, { action: 'review_addendum', addendumId: x.id })).status).toBe(404);
    expect((await act('coordinator', id, { action: 'request_formal' })).status).toBe(200);
  });
  it('after a Go, warns, opens the compliance review again, and can send the tender back', async () => {
    for (const r of (await get(id)).requirements) await act('coordinator', id, { action: 'requirement', requirementId: r.id, status: 'met', reason: 'checked', response: 'Yes' });
    await act('coordinator', id, { action: 'bid_cost', hours: 40, value: 100000 });
    expect((await act('executive', id, { action: 'formal', decision: 'go', comments: 'Good fit' })).status).toBe(200);
    expect((await act('reviewer', id, { action: 'compliance_review' })).status).toBe(200);
    await q(`insert into requirements (tender_id, text) values ($1,'Provide a signed copy of Addendum 2.')`, [id]);
    const [a] = await q(`insert into addenda (tender_id, filename, after_go) values ($1,'a2.eml',true) returning id`, [id]);
    expect((await act('coordinator', id, { action: 'submit', submittedAt: new Date().toISOString(), method: 'portal' })).status).toBe(409);
    await act('coordinator', id, { action: 'review_addendum', addendumId: a.id });
    const d = await get(id);
    expect(d.tender.stage).toBe('proposal'); expect(d.tender.compliance_reviewed_at).toBeNull();
    expect(d.packages[0].content.complianceMatrix.some((r: any) => /Addendum 2/.test(r.requirement))).toBe(true);
    expect((await act('coordinator', id, { action: 'reopen_formal', comments: '' })).status).toBe(400);
    expect((await act('coordinator', id, { action: 'reopen_formal', comments: 'Scope doubled' })).status).toBe(200);
    expect((await get(id)).tender).toMatchObject({ stage: 'go_no_go', formal_decision: null });
  });
});

describe('cost to bid', () => {
  it('calculates only from what people entered', async () => {
    expect((await get(id)).bid).toMatchObject({ hours: 40, cost: null, winRate: null });
    expect((await http('admin', settings.PUT, { method: 'PUT', json: { key: 'bidding', value: { hourlyRate: 150, currency: 'AUD' } } })).status).toBe(200);
    expect((await get(id)).bid).toMatchObject({ cost: 6000, share: 0.06 });
    expect(bidCost({ bid_hours: 40, bid_value: null }, { ...DEFAULTS, bidding: { hourlyRate: 150, currency: 'AUD' } }, 2, 6)).toMatchObject({ winRate: 0.25, perWin: 24000 });
    expect(bidCost({ bid_hours: null, bid_value: null }, DEFAULTS, 9, 1).cost).toBeNull();
    expect((await act('pm', id, { action: 'bid_cost', hours: 1, value: null })).status).toBe(403);
    expect((await act('coordinator', id, { action: 'bid_cost', hours: -1, value: null })).status).toBe(400);
  });
});

describe('calendar', () => {
  it('writes a valid file with stable ids, so a second import updates the entries', async () => {
    const a = (await http('coordinator', calendarRoute.GET, { query: `?tender=${id}` })).data.toString() as string;
    const uid = (s: string) => [...s.matchAll(/^UID:(.*)$/gm)].map((m) => m[1]);
    expect(a.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true); expect(a).toContain(`${id}-closing`);
    expect(uid(a)).toEqual(uid((await http('coordinator', calendarRoute.GET, { query: `?tender=${id}` })).data.toString()));
    const t = await tenderBy('RSC-2027-014');
    expect(a).toContain(`DTEND:${t.closing_at.toISOString().replace(/[-:]|\.\d+/g, '')}`);
  });
  it('opens Outlook with the right time, and keeps a confidential title out of the address', () => {
    const t = { code: 'TND-1', title: 'A & B #1', closing_at: '2027-01-20T04:00:00.000Z', closing_has_time: true, timezone: 'Australia/Brisbane' };
    const u = new URL(outlookLink(t, 'work'));
    expect(u.host).toBe('outlook.office.com'); expect(u.searchParams.get('subject')).toBe('Tender closes: A & B #1'); expect(u.searchParams.get('enddt')).toBe('2027-01-20T04:00:00.000Z');
    expect(outlookLink({ ...t, confidential: true }, 'personal')).not.toMatch(/A%20%26/); expect(new URL(outlookLink({ ...t, closing_has_time: false }, 'personal')).searchParams.get('startdt')).toBe('2027-01-20');
  });
  it('hides confidential tenders and escapes text', async () => {
    await q('update tenders set confidential = true where id = $1', [id]);
    expect((await http('pm', calendarRoute.GET)).status).toBe(400); expect((await http('pm', calendarRoute.GET, { query: `?tender=${id}` })).status).toBe(404);
    await q('update tenders set confidential = false where id = $1', [id]);
    const s = ics([{ uid: 'u', at: new Date(), title: 'A, b; c\nEND:VEVENT ' + 'ကမ်း'.repeat(30), text: '', seq: 1, hours: 1 }]);
    expect(s.match(/^END:VEVENT/gm)).toHaveLength(1); expect(s).toContain('A\\, b\\; c\\n');
    for (const l of s.split('\r\n')) expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75);
    expect(s).not.toContain('\uFFFD');
  });
});

describe('reminders', () => {
  const rows = () => q('select kind, step, status, people, channel, error from reminders where tender_id = $1 order by created_at, step', [id]);
  it('reminds once for each step, names the stand-in, and stops when the wait is over', async () => {
    await checkReminders(); expect(await rows()).toHaveLength(0);
    await ago(25); await checkReminders(); await checkReminders();
    expect(await rows()).toMatchObject([{ kind: 'formal', step: 1, status: 'sent', people: 'Eva Executive', channel: 'Simulated Teams channel' }]);
    const today = await localDay(); await http('executive', cover.POST, { json: { userId: who('Eva'), standInId: who('Remy'), from: today, to: today } });
    await ago(60); await checkReminders();
    // A changed stage_since is a new wait, so only the latest step is announced.
    expect((await rows()).at(-1)).toMatchObject({ step: 2, people: 'Remy Reviewer (for Eva Executive)' }); expect(await rows()).toHaveLength(2);
    await act('reviewer', id, { action: 'formal', decision: 'hold', comments: 'Waiting for the client' });
    await ago(100); await checkReminders(); expect(await rows()).toHaveLength(2);
  });
  it('warns before the closing date, and again when the date moves', async () => {
    const at = (h: number) => q(`update tenders set closing_at = date_trunc('second', now()) + make_interval(hours => $2) where id = $1`, [id, h]);
    await at(60); await checkReminders(); await checkReminders();
    expect((await rows()).filter((r) => r.kind === 'closing')).toHaveLength(1);
    await at(20); await checkReminders();
    expect((await rows()).filter((r) => r.kind === 'closing').at(-1)).toMatchObject({ step: 2, people: 'Cora Coordinator' });
  });
  it('posts to Teams, hides confidential titles, retries after an error, and never shows the address', async () => {
    const got: any[] = []; let code = 500;
    const srv = createServer((r, w) => { let b = ''; r.on('data', (c) => (b += c)).on('end', () => { got.push(JSON.parse(b)); w.writeHead(code).end(); }); });
    await new Promise<void>((ok) => srv.listen(0, ok));
    process.env.TEAMS_WEBHOOK_URL = `http://localhost:${(srv.address() as any).port}/hook?sig=topsecret`;
    try {
      await q(`update tenders set confidential = true, closing_at = now() + interval '10 hours' where id = $1`, [id]);
      expect(await checkReminders()).toBe(0);
      expect((await rows()).at(-1)).toMatchObject({ status: 'queued', error: 'Microsoft Teams did not accept the message (500).' });
      expect(JSON.stringify(got[0])).toContain('Confidential tender'); expect(JSON.stringify(got[0])).not.toContain((await tenderBy('RSC-2027-014')).title);
      code = 202; await q(`update reminders set next_at = now()`); expect(await checkReminders()).toBe(1);
      expect((await rows()).at(-1)).toMatchObject({ status: 'sent', channel: 'Microsoft Teams' });
      expect(JSON.stringify(await q('select * from reminders'))).not.toContain('topsecret');
      process.env.TEAMS_WEBHOOK_URL = 'http://example.test/x'; await q(`update tenders set closing_at = now() + interval '9 hours' where id = $1`, [id]);
      await checkReminders(); expect((await rows()).at(-1)!.error).toMatch(/https/);
    } finally { delete process.env.TEAMS_WEBHOOK_URL; srv.close(); }
    expect(card([{ title: '[x](http://evil)', text: '', people: '', path: '/', urgent: false }]).attachments[0].content.body[1]).toMatchObject({ items: [{ type: 'RichTextBlock' }, {}, {}] });
  });
  it('sends nothing when turned off', async () => {
    const n = (await rows()).length;
    await http('admin', settings.PUT, { method: 'PUT', json: { key: 'reminders', value: { ...DEFAULTS.reminders, enabled: false } } });
    await q(`update reminders set status = 'sent'`); await q(`update tenders set closing_at = now() + interval '5 hours' where id = $1`, [id]);
    await checkReminders(); expect(await rows()).toHaveLength(n);
  });
});

describe('progress of a new file', () => {
  it('follows the real state: waiting, reading, assessing, failed and ready', async () => {
    const [i] = await q(`select * from intakes where status = 'done' and result::text like '%created%' limit 1`), tid = i.result[0].tenderId;
    const at = async (x: object = {}) => (await progress([{ ...i, updated_at: new Date(), ...x }]))[0];
    expect(await at({ status: 'queued' })).toMatchObject({ at: 'waiting', paused: false });
    expect((await at({ status: 'processing' })).at).toBe('reading');
    expect(await at()).toMatchObject({ at: 'ready', tenders: [{ id: tid }] });
    const [j] = await q(`insert into jobs (type, payload) values ('assess', $1) returning id`, [JSON.stringify({ id: tid })]);
    expect((await at()).at).toBe('assessing');
    await q(`update jobs set last_error = 'AI service error 503.' where id = $1`, [j.id]);
    expect((await at()).note).toMatch(/503/);
    await http('admin', settings.PUT, { method: 'PUT', json: { key: 'agents', value: { ...DEFAULTS.agents, analyst: { enabled: false, model: '' } } } });
    expect((await at()).paused).toBe(true);
    await q(`update jobs set status = 'failed' where id = $1`, [j.id]);
    expect((await at()).at).toBe('failed');
    expect(await progress([{ ...i, updated_at: new Date(Date.now() - 20 * 60_000) }])).toEqual([]);
  });
});
