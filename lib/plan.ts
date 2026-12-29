import { activeAbsences, fitsDecision, visibility, type User } from './auth';
import { bidCost, record } from './bid';
import { q, type Row } from './db';
import { listTenders } from './register';
import { getSettings } from './settings';
import { daysLeft, wallClock, zonedToUtc } from './text';

export const fromLocal = (day: string, tz: string) => zonedToUtc(`${day}T00:00`, tz);
const DAY = 86_400_000;

/** Every tender that waits for a decision, and who can make it. */
export async function approvals(user: User) {
  const s = await getSettings(), away = await activeAbsences(), covers = away.filter((a) => a.stand_in_id === user.id), r = await record();
  const people = await q('select id, name, role, portfolio from users where active order by name');
  const list = (await listTenders(user)).filter((t) => t.stage === 'pursuit' || t.stage === 'go_no_go'), ids = list.map((t) => t.id);
  const must = await q(`select tender_id, count(*)::int as n, count(*) filter (where status = 'met')::int as met, count(*) filter (where status = 'not_met')::int as failed from requirements where mandatory and replaced_at is null and tender_id = any($1) group by tender_id`, [ids]);
  const unread = new Set((await q('select distinct tender_id from addenda where reviewed_at is null and tender_id = any($1)', [ids])).map((x) => x.tender_id)), clash = new Set((await q(`select distinct tender_id from changes where status = 'conflict' and tender_id = any($1)`, [ids])).map((x) => x.tender_id));
  const rows = list.map((t) => {
    const kind = t.stage === 'pursuit' ? ('pursuit' as const) : ('formal' as const), m = must.find((x) => x.tender_id === t.id);
    const who = people.filter((u) => fitsDecision(s, kind, u as any, t)).map((u) => { const a = away.find((x) => x.user_id === u.id); return a ? `${a.stand_in} (for ${u.name})` : u.name; });
    const state = t.pursuit_decision === 'more_info' && kind === 'pursuit' ? 'More information was requested' : t.formal_decision === 'hold' && kind === 'formal' ? 'On hold' : null;
    return { id: t.id, code: t.code, title: t.title, client: t.client, closing_at: t.closing_at, timezone: t.timezone, closing_has_time: t.closing_has_time, score: t.score, advice: t.recommendation, kind, state, who, mine: [user, ...covers].some((x) => fitsDecision(s, kind, x, t)),
      waited: Math.floor((Date.now() - +t.stage_since) / DAY), left: daysLeft(t.closing_at), must: { all: m?.n ?? 0, met: m?.met ?? 0, failed: m?.failed ?? 0 }, bid: bidCost(t, s, r.won, r.lost), notes: [...(unread.has(t.id) ? ['An addendum has not been read'] : []), ...(clash.has(t.id) ? ['Two sources disagree'] : [])] };
  });
  const v = await visibility(user);
  const done = await q(`select d.id, d.kind, d.decision, d.created_at, u.name as person, f.name as instead_of, t.id as tender_id, t.code, t.title from decisions d join tenders t on t.id = d.tender_id join users u on u.id = d.user_id left join users f on f.id = d.for_user_id where ${v.sql} order by d.created_at desc limit 8`, [v.param]);
  return { mine: rows.filter((x) => x.mine), others: rows.filter((x) => !x.mine), done };
}

export type Entry = { id: string; day: string; time: string | null; title: string; code: string; kind: 'closing' | 'internal'; soon: boolean };
/** One month of closing dates and internal deadlines. A day is the day in the timezone of the tender. */
export async function monthPlan(user: User, month: string) {
  const open = (await listTenders(user, { stage: 'open' })).filter((t) => t.stage !== 'awaiting'), now = Date.now(), out: Entry[] = [];
  const local = (d: Date | string, tz: string | null) => wallClock(new Date(d), tz ?? 'UTC').replace(' ', 'T');
  const packs = await q(`select tender_id, content->'internalDeadlines' as dates from packages where kind = 'proposal' and tender_id = any($1)`, [open.map((t) => t.id)]);
  for (const t of open) {
    if (t.closing_at) { const l = local(t.closing_at, t.timezone), d = +t.closing_at - now; out.push({ id: t.id, code: t.code, title: t.title, day: l.slice(0, 10), time: t.closing_has_time ? l.slice(11, 16) : null, kind: 'closing', soon: d > 0 && d < 7 * DAY }); }
    if (['proposal', 'submission'].includes(t.stage)) for (const x of packs.find((p) => p.tender_id === t.id)?.dates ?? []) { const l = local(x.due, t.timezone); out.push({ id: t.id, code: t.code, title: `${x.task}: ${t.title}`, day: l.slice(0, 10), time: l.slice(11, 16), kind: 'internal', soon: false }); }
  }
  return { entries: out.filter((e) => e.day.startsWith(month)).sort((a, b) => `${a.day}${a.time ?? '99'}`.localeCompare(`${b.day}${b.time ?? '99'}`)), warnings: await warnings(open), next: out.filter((e) => e.kind === 'closing' && e.day >= new Date(now).toISOString().slice(0, 10)).map((e) => e.day).sort()[0] ?? null, undated: open.filter((t) => !t.closing_at).map((t) => ({ id: t.id, code: t.code, title: t.title })) };
}
const NEAR = 3;
/** Closing dates of one person that lie close together, dates while the person is away, and dates without a person. */
async function warnings(open: Row[]) {
  const now = Date.now(), dated = open.filter((t) => t.closing_at && +t.closing_at > now).sort((a, b) => +a.closing_at - +b.closing_at), out: { text: string; tenders: { id: string; code: string; title: string }[] }[] = [];
  const pick = (t: Row) => ({ id: t.id, code: t.code, title: t.title });
  for (const who of new Set(dated.map((t) => t.responsible_id as string | null).filter(Boolean))) {
    const mine = dated.filter((t) => t.responsible_id === who);
    let run: Row[] = [mine[0]];
    const flush = () => { if (run.length > 1) out.push({ text: `${run[0].responsible} has ${run.length} tenders that close within ${NEAR} days of each other.`, tenders: run.map(pick) }); };
    for (const t of mine.slice(1)) if (+t.closing_at - +run.at(-1)!.closing_at <= NEAR * DAY) run.push(t); else { flush(); run = [t]; }
    flush();
  }
  const away = await q(`select a.user_id, a.from_date::text as f, a.to_date::text as t, i.name as stand_in from absences a join users i on i.id = a.stand_in_id where a.ended_at is null`);
  for (const t of dated) { const d = wallClock(new Date(t.closing_at), t.timezone ?? 'UTC').slice(0, 10), a = away.find((x) => x.user_id === t.responsible_id && d >= x.f && d <= x.t); if (a) out.push({ text: `${t.responsible} is away when this tender closes. ${a.stand_in} stands in for decisions, but not for this work.`, tenders: [pick(t)] }); }
  const none = dated.filter((t) => !t.responsible_id && t.stage !== 'identified' && t.stage !== 'pursuit' && +t.closing_at - now < 21 * DAY);
  if (none.length) out.push({ text: `${none.length === 1 ? 'One tender closes' : `${none.length} tenders close`} within 3 weeks and nobody is responsible.`, tenders: none.map(pick) });
  return out;
}
