/**
 * Tests the real AI on the synthetic RFP pack, with the app's own code, and compares the results with the right answers.
 * Each run makes its own database (tender_accuracy_..._test), deletes it at the end, and never touches the data of the app.
 *   npm run accuracy             all tests (about 40 AI calls)
 *   npm run accuracy -- quick    one RFP and its two addenda, to see that everything works
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { ADDENDA, COMPANIES, RFPS, wanted, type Company, type Rfp } from './accuracy-truth';

const quick = process.argv.includes('quick'), PACK = join(process.cwd(), 'rfp-pack'), DB = `tender_accuracy_${Date.now()}_test`;
const stop = (m: string): never => { console.error(`\n${m}`); process.exit(1); };
if (!process.env.DATABASE_URL) stop('DATABASE_URL is missing in .env.local.');
if (!process.env.GEMINI_API_KEY) stop('GEMINI_API_KEY is empty in .env.local. This test needs the real AI service.');
const home = new URL(process.env.DATABASE_URL!), own = new URL(home); own.pathname = `/${DB}`;
process.env.JOBS = 'manual'; process.env.SHAREPOINT_SIM_DIR = mkdtempSync(join(tmpdir(), 'acc-')); process.env.MAIL_SIM_DIR = mkdtempSync(join(tmpdir(), 'acm-'));
if (process.env.GEMINI_BASE_URL) console.log(`Attention: a stand-in for the AI service is used (${process.env.GEMINI_BASE_URL}). These are not real results.`);

const round = (n: number, d = 0) => Math.round(n * 10 ** d) / 10 ** d;
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]+/g, '');
type Check = { area: string; file: string; what: string; ok: boolean; want: string; got: string };
/** Keeps every answer of the AI as it came, so that a mistake can be traced to the AI or to the app. The key is in the request header and is not kept. */
const answers: { ask: string; answer: string }[] = [], send = globalThis.fetch;
globalThis.fetch = async (url, init) => { const r = await send(url, init); if (/generateContent/.test(String(url)) && r.ok) { const j: any = await r.clone().json().catch(() => null), p = String(JSON.parse(String(init?.body)).contents?.[0]?.parts?.[0]?.text ?? ''); answers.push({ ask: /File name: (.*)/.exec(p)?.[1] ?? 'assessment', answer: (j?.candidates?.[0]?.content?.parts ?? []).filter((x: any) => !x.thought).map((x: any) => x.text ?? '').join('') }); } return r; };
const checks: Check[] = [], notes: object[] = [], runs: any[] = [];
const add = (area: string, file: string, what: string, ok: boolean, want: unknown, got: unknown) => { checks.push({ area, file: file.slice(0, 2) + (/Addendum_(\d+)/.exec(file)?.[0].replace('_', ' ').replace(/^/, ' ') ?? ''), what, ok, want: String(want), got: String(got ?? 'nothing').slice(0, 300) }); if (!ok) console.log(`    wrong: ${what}. Expected ${want}. Got ${String(got ?? 'nothing').slice(0, 110)}`); };

async function main() {
  const admin = new pg.Client({ connectionString: home.href }); await admin.connect();
  // The lock belongs to this connection, so it is free again as soon as the test ends or is stopped.
  if (!(await admin.query('select pg_try_advisory_lock(7002) as ok')).rows[0].ok) stop('Another accuracy test is still running. Wait until it ends, or stop it with Ctrl+C in its window.');
  for (const d of (await admin.query(`select datname from pg_database where datname like 'tender\\_accuracy\\_%'`)).rows) await admin.query(`drop database if exists "${d.datname}" with (force)`);
  await admin.query(`create database ${DB}`);
  process.env.DATABASE_URL = own.href;
  const { one, q, pool } = await import('../lib/db'), { migrate } = await import('../lib/migrate'), { seed } = await import('../lib/seed'), { createIntake } = await import('../lib/intake'), { runJobs } = await import('../lib/jobs');
  const { assessTender } = await import('../lib/assess'), { DEFAULTS } = await import('../lib/settings'), { defaultModel } = await import('../lib/ai');
  const pages: Record<string, [string, string][]> = JSON.parse(readFileSync(join(PACK, 'pages.json'), 'utf8'));
  const model = defaultModel(), price = { in: Number(process.env.PRICE_IN ?? DEFAULTS.budget.inputPrice), out: Number(process.env.PRICE_OUT ?? DEFAULTS.budget.outputPrice) };

  const put = (key: string, value: unknown) => q('insert into settings (key, value) values ($1,$2) on conflict (key) do update set value = $2', [key, JSON.stringify(value)]);
  const fresh = async () => { await q('drop schema public cascade'); await q('create schema public'); await migrate(); await seed('accuracy-test-only'); await put('profile', COMPANIES.strong.profile); await put('agents', { ...DEFAULTS.agents, analyst: { enabled: false, model: '' } }); };
  let seen = new Set<string>();
  /** Copies the new entries of the app's own work list: time, tokens and errors as the app measured them. */
  const collect = async (step: string) => { for (const r of await q(`select id, agent, label, status, error, provider, tokens_in, tokens_out, extract(epoch from finished_at - started_at)::float8 as seconds from agent_runs where finished_at is not null order by started_at`)) if (!seen.has(r.id)) { seen.add(r.id); const cost = (r.tokens_in * price.in + r.tokens_out * price.out) / 1e6; runs.push({ step, ...r, seconds: round(r.seconds, 1), cost: round(cost, 5) }); console.log(`    ${r.agent} ${r.status}, ${round(r.seconds, 1)} s, ${r.tokens_in} + ${r.tokens_out} tokens, US$${cost.toFixed(4)}${r.error ? `, ${r.error}` : ''}`); if (r.error && /40[0123]|API key|credit|quota|billing/i.test(r.error)) { save(); stop(`The AI service refused the request: ${r.error}\nCheck the key and its credits, then run the command again.`); } } };
  /** A free key allows only a few calls a minute. Then the test waits instead of failing. */
  const rest = async () => { if (/usage limit|too long|could not be reached|error 5\d\d/i.test(runs.at(-1)?.error ?? '')) { console.log('    waiting one minute for the AI service'); await new Promise((r) => setTimeout(r, 60_000)); return true; } return false; };
  const drain = async (step: string) => { for (let i = 0; i < 4; i++) { await q(`update jobs set run_at = now() where status = 'queued' and type <> 'assess'`); await runJobs(); await collect(step); await rest(); if (!(await one(`select 1 from jobs where status = 'queued' and type <> 'assess'`))) return; } };
  const read = async (file: string, step: string) => { console.log(`  ${file}`); const id = await createIntake({ filename: file, content: readFileSync(join(PACK, file)) }, null); await drain(step); const row = await one('select * from intakes where id = $1', [id]); if (!row) throw new Error(`The entry for ${file} disappeared from the database ${DB}. Another program changed it.`); return row; };
  const tender = (ref: string) => one('select * from tenders where reference = $1 order by created_at limit 1', [ref]);
  const reqsOf = (id: string) => q('select r.id, r.text, r.quote, r.page, r.mandatory, r.category, r.status, r.rationale, d.filename from requirements r left join documents d on d.id = r.document_id where r.tender_id = $1 order by r.created_at', [id]);
  const save = () => { mkdirSync('accuracy-results', { recursive: true }); const f = join('accuracy-results', `results-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}${quick ? '-quick' : ''}.json`); writeFileSync(f, JSON.stringify({ made: new Date().toISOString(), model, standIn: !!process.env.GEMINI_BASE_URL, quick, price, checks, runs, notes, answers }, null, 1)); return f; };

  /** Is the quote on that page? The page text comes from another PDF reader than the one in the app. */
  const proves = (file: string, quote: string, page: number | null) => {
    const want = plain(quote), on = (p: [string, string]) => p.some((t) => plain(t).includes(want));
    const at = (pages[file] ?? []).findIndex(on);
    if (page && pages[file]?.[page - 1] && on(pages[file][page - 1])) return 'right';
    if (at >= 0) return page === null ? 'right' : 'other page';
    const words = quote.toLowerCase().match(/[a-z0-9]+/g) ?? [], near = (pages[file] ?? []).map((p) => { const have = new Set(p[1].toLowerCase().match(/[a-z0-9]+/g)); return words.filter((w) => have.has(w)).length / (words.length || 1); });
    return page && (near[page - 1] ?? 0) === 1 ? 'right words, other order' : 'not found';
  };

  const sources = async (t: any, file: string) => {
    const all: { what: string; quote: string; page: number | null; filename: string }[] = [...Object.entries(t.evidence as Record<string, any>).map(([k, v]) => ({ what: k, ...v })), ...Object.entries(t.lists as Record<string, any[]>).flatMap(([k, v]) => v.map((x) => ({ what: k, ...x }))), ...(await reqsOf(t.id)).map((r) => ({ what: 'requirement', quote: r.quote, page: r.page, filename: r.filename }))].filter((x) => x.filename === file);
    const bad = all.map((x) => ({ ...x, r: proves(file, x.quote, x.page) })).filter((x) => !['right', 'right words, other order'].includes(x.r));
    add('Sources', file, `${all.length} source quotes are in the document, on the stated page`, !bad.length, `${all.length} of ${all.length}`, `${all.length - bad.length} of ${all.length}${bad.length ? `. ${bad.map((b) => `${b.what} (${b.r}): "${b.quote.slice(0, 60)}"`).join('; ')}` : ''}`);
    notes.push({ kind: 'sources', file, total: all.length, bad });
  };

  const verify = async (r: Rfp, intake: any) => {
    const f = r.file, t = await tender(r.ref);
    add('Email and file type', f, 'Recognised as a new tender', intake.category === 'new_tender', 'new_tender', intake.category);
    add('Extraction', f, 'Reference number', !!t, r.ref, t?.reference ?? intake.error ?? JSON.stringify(intake.result));
    if (!t) return;
    add('Extraction', f, 'Title', plain(t.title) === plain(r.title), r.title, t.title);
    add('Extraction', f, 'Client', r.client.test(t.client ?? ''), r.client.source, t.client);
    add('Extraction', f, 'Publication date', t.publication_date === r.published, r.published, t.publication_date);
    add('Extraction', f, 'Closing date, time and timezone', t.closing_at?.toISOString() === r.closing, `${r.closing} (${r.closingText})`, `${t.closing_at?.toISOString()} (${t.timezone})`);
    add('Extraction', f, 'Location', r.location.test(t.location ?? ''), r.location.source, t.location);
    add('Extraction', f, 'Project type', r.type.test(t.project_type ?? ''), r.type.source, t.project_type);
    add('Extraction', f, 'How to submit', r.submit.every((x) => x.test(t.submission_instructions ?? '')), r.submit.map((x) => x.source).join(' + '), t.submission_instructions);
    const reqs = await reqsOf(t.id), must = reqs.filter((x) => x.mandatory), text = (x: any) => `${x.text} ${x.quote}`;
    for (const n of r.needs) { const all = n.terms.every((re) => reqs.some((x) => re.test(text(x)))), firm = n.terms.every((re) => must.some((x) => re.test(text(x)))); add('Mandatory requirements', f, `${n.id} found and marked mandatory`, firm, n.terms.map((x) => x.source).join(' + ').slice(0, 120), firm ? 'found' : all ? 'found, but not marked mandatory' : 'not found'); }
    const ev: any[] = t.lists.evaluation ?? [];
    for (const [re, w] of r.weights) add('Evaluation criteria', f, `${re.source} ${w}%`, ev.some((x) => re.test(text(x)) && new RegExp(`\\b${w}\\s?%`).test(text(x))), `${w}%`, ev.map((x) => x.text).join(' | '));
    for (const re of r.deliverables) add('Deliverables', f, re.source, (t.lists.deliverables ?? []).some((x: any) => re.test(text(x))), 'listed', (t.lists.deliverables ?? []).map((x: any) => x.text).join(' | '));
    for (const re of r.insurance) add('Insurance', f, re.source, [...(t.lists.insurance ?? []), ...reqs].some((x: any) => re.test(text(x))), 'listed', (t.lists.insurance ?? []).map((x: any) => x.text).join(' | '));
    await sources(t, f);
    const thrown = await one(`select detail from audit_log where tender_id = $1 and action = 'Tender registered'`, [t.id]);
    notes.push({ kind: 'read', file: f, tender: { title: t.title, reference: t.reference, client: t.client, published: t.publication_date, closing: t.closing_at, timezone: t.timezone, location: t.location, type: t.project_type, portfolio: t.portfolio, scope: t.scope, submit: t.submission_instructions }, lists: t.lists, requirements: reqs.map(({ text, mandatory, category, quote, page }) => ({ text, mandatory, category, quote, page })), discarded: thrown?.detail?.discarded ?? [] });
  };

  const amend = async (a: (typeof ADDENDA)[number]) => {
    const r = RFPS[a.rfp], before = await tender(r.ref), count = (await one('select count(*)::int as n from tenders'))!.n;
    if (!before) return add('Addenda', a.file, 'The tender it belongs to exists', false, r.ref, 'missing');
    const i = await read(a.file, 'addendum'), t = (await tender(r.ref))!, now = (await one('select count(*)::int as n from tenders'))!.n;
    add('Addenda', a.file, 'Recognised as an amendment', ['addendum', 'deadline_extension'].includes(i.category), 'addendum', i.category);
    add('Addenda', a.file, 'Updates the existing tender, no second record', now === count && i.result?.[0]?.outcome === 'updated' && i.result?.[0]?.tenderId === before.id, 'updated', `${i.result?.[0]?.outcome} ${i.result?.[0]?.note ?? i.error ?? ''}`);
    add('Closing dates', a.file, a.moves ? 'New closing date is taken over' : 'Closing date stays as it is', t.closing_at?.toISOString() === a.closing, a.closing, t.closing_at?.toISOString());
    const odd = await q(`select field from changes where tender_id = $1 and status = 'conflict' and document_id in (select id from documents where tender_id = $1 and filename = $2)`, [t.id, a.file]);
    add('Addenda', a.file, 'Causes no false conflict', !odd.length, 'none', odd.map((x) => x.field).join(', ') || 'none');
    const w = await one('select * from addenda where tender_id = $1 order by created_at desc limit 1', [t.id]), reqs = await reqsOf(t.id), mine = reqs.filter((x) => x.filename === a.file), say = JSON.stringify([w?.changes, w?.added, w?.items, mine.map((x) => [x.text, x.quote])]);
    for (const [what, res] of a.news) add('Addenda', a.file, `Recorded: ${what}`, res.every((x) => x.test(say)), res.map((x) => x.source).join(' + '), res.every((x) => x.test(say)) ? 'recorded' : 'not recorded');
    for (const [what, re] of a.old) { const left = reqs.filter((x) => x.mandatory && x.filename !== a.file && re.test(`${x.text} ${x.quote}`)), flagged = left.filter((x) => (w?.recheck ?? []).some((y: any) => y.id === x.id)); add('Replaced requirements', a.file, `Old rule is marked for a new check: ${what}`, left.length === flagged.length, 'marked', left.length ? `${flagged.length} of ${left.length} marked: ${left.map((x) => x.text).join(' | ')}` : 'no longer listed'); }
    if (a.moves) await sources(t, a.file);
    notes.push({ kind: 'addendum', file: a.file, tender: (await one('select lists from tenders where id = $1', [t.id]))!.lists, record: w && { changes: w.changes, added: w.added, items: w.items, recheck: w.recheck } });
  };

  const same = async (file: string, ref: string) => { const a = await tender(ref), n = (await one('select count(*)::int as n from tenders'))!.n, reqs = (await reqsOf(a!.id)).length; const i = await read(file, 'again'), b = await tender(ref); add('Same file again', file, 'Nothing is added or changed', (await one('select count(*)::int as n from tenders'))!.n === n && +b!.closing_at === +a!.closing_at && (await reqsOf(b!.id)).length === reqs && ['duplicate', 'linked'].includes(i.result?.[0]?.outcome), 'duplicate, no change', `${i.result?.[0]?.outcome}, closing ${b!.closing_at?.toISOString()}`); };

  const advise = async (c: Company, n: number, step: string, want: string = wanted(c, n)) => {
    const r = RFPS[n], t = await tender(r.ref); if (!t) return;
    await put('profile', COMPANIES[c].profile); console.log(`  ${r.ref}, ${COMPANIES[c].label}`);
    try { try { await assessTender(t.id); } catch (e) { await collect('assessment'); if (!(await rest())) throw e; await assessTender(t.id); } } catch (e: any) { await collect('assessment'); return add('Go / No-Go', r.file, `${COMPANIES[c].label}${step}`, false, want, `error: ${e.message}`); }
    await collect('assessment');
    const a = (await one('select * from assessments where tender_id = $1 order by created_at desc limit 1', [t.id]))!, reqs = await reqsOf(t.id);
    add('Go / No-Go', r.file, `${COMPANIES[c].label}${step}`, want === 'not No-Go' ? a.recommendation !== 'No-Go' : a.recommendation === want, want, `${a.recommendation}, score ${a.score}`);
    if (c === 'strong') { const wrong = reqs.filter((x) => x.mandatory && x.status === 'not_met'); add('Requirement judgements', r.file, 'No requirement is wrongly judged as failed', !wrong.length, 'none', wrong.map((x) => `${x.text}: ${x.rationale}`).join(' | ') || 'none'); }
    if (c === 'partial') { const two = reqs.filter((x) => x.mandatory && /two .*business cases?/i.test(x.text)); add('Requirement judgements', r.file, `A list with too few projects is to be checked, not failed${step}`, two.length > 0 && two.every((x) => x.status === 'unknown'), 'unknown', two.map((x) => `${x.status}: ${x.rationale}`).join(' | ') || 'requirement not found'); }
    if (c === 'role') { const lead = reqs.filter((x) => x.mandatory && /fieldwork manager/i.test(x.text)); add('Requirement judgements', r.file, `A project manager is not taken for a fieldwork manager${step}`, lead.length > 0 && lead.every((x) => x.status === 'unknown'), 'unknown', lead.map((x) => `${x.status}: ${x.rationale}`).join(' | ') || 'requirement not found'); }
    if (c === 'insurance') { const pi = reqs.filter((x) => x.mandatory && /indemnity/i.test(x.text)), need = wanted(c, n) === 'No-Go' ? 'not_met' : 'met'; add('Requirement judgements', r.file, `Professional indemnity is judged as ${need}`, pi.length > 0 && pi.every((x) => x.status === need), need, pi.map((x) => `${x.status}: ${x.text}`).join(' | ')); }
    notes.push({ kind: 'advice', company: c, rfp: r.ref, step, recommendation: a.recommendation, score: a.score, explanation: a.explanation, criteria: a.criteria.map((x: any) => ({ key: x.key, score: x.score, reason: x.reason })), requirements: reqs.map((x) => ({ text: x.text, mandatory: x.mandatory, status: x.status, reason: x.rationale })) });
  };

  const rfps = quick ? RFPS.slice(0, 1) : RFPS, addenda = quick ? ADDENDA.slice(0, 2) : ADDENDA;
  console.log(`Model: ${model}. Database: ${DB}. ${quick ? 'Quick test.' : 'Full test.'}\n`);
  await fresh();
  console.log('1. Read the RFPs'); for (const r of rfps) await verify(r, await read(r.file, 'rfp'));
  if (!quick) { console.log('\n2. Advice before the addendum'); await advise('offshore', 2, ', before the addendum', 'not No-Go'); }
  console.log('\n3. Read the addenda'); for (const a of addenda) await amend(a);
  console.log('\n4. The same files again'); await same(RFPS[0].file, RFPS[0].ref); await same(ADDENDA[0].file, RFPS[0].ref);
  console.log('\n5. Go / No-Go advice'); for (const c of (Object.keys(COMPANIES) as Company[]).filter((x) => !['partial', 'role'].includes(x))) for (let n = 0; n < rfps.length; n++) if (!quick || c !== 'offshore') await advise(c, n, '');
  console.log('\n   The same incomplete profile three times'); for (let n = 1; n <= 3; n++) await advise('partial', 0, `, time ${n}`, 'Hold');
  if (!quick) for (let n = 1; n <= 3; n++) await advise('role', 5, `, time ${n}`, 'Hold');
  console.log('\n6. Addendum 01 arrives after Addendum 02'); await fresh(); seen = new Set();
  await read(RFPS[0].file, 'late'); const second = await read(ADDENDA[1].file, 'late'), first = await read(ADDENDA[0].file, 'late'), both = [second, first].every((i) => i.result?.[0]?.outcome === 'updated');
  const late = await tender(RFPS[0].ref); add('Closing dates', ADDENDA[0].file, 'A late, older addendum does not bring back an old date', both && late?.closing_at?.toISOString() === ADDENDA[1].closing, ADDENDA[1].closing, `${late?.closing_at?.toISOString()}${both ? '' : ', but an addendum did not find its tender'}`);

  const file = save(), areas = [...new Set(checks.map((c) => c.area))];
  console.log('\nResult'); for (const a of areas) { const c = checks.filter((x) => x.area === a); console.log(`  ${a.padEnd(26)} ${c.filter((x) => x.ok).length} of ${c.length}`); }
  const ok = checks.filter((x) => x.ok).length, cost = runs.reduce((n, r) => n + r.cost, 0), secs = (a: string, s?: string) => { const x = runs.filter((r) => r.agent === a && (!s || r.step === s) && r.status === 'done').map((r) => r.seconds); return x.length ? `${round(x.reduce((m, v) => m + v, 0) / x.length, 1)} s on average, ${Math.max(...x)} s at most` : 'none'; };
  console.log(`  ${'All checks'.padEnd(26)} ${ok} of ${checks.length} (${round((100 * ok) / checks.length, 1)}%)\n\n  Reading an RFP: ${secs('watcher', 'rfp')}\n  Reading an addendum: ${secs('watcher', 'addendum')}\n  One assessment: ${secs('analyst')}\n  AI cost of this test: US$${cost.toFixed(3)} (${runs.length} runs, ${runs.filter((r) => r.status !== 'done').length} failed)\n\nSaved in ${file}. Send this file to Claude for the report. It contains no key and no password.`);
  await pool().end(); await admin.query(`drop database if exists ${DB} with (force)`); await admin.end();
}
main().catch((e) => { console.error(e); mkdirSync('accuracy-results', { recursive: true }); writeFileSync(join('accuracy-results', 'stopped.json'), JSON.stringify({ error: String(e?.message ?? e), checks, runs, notes, answers }, null, 1)); process.exit(1); });
