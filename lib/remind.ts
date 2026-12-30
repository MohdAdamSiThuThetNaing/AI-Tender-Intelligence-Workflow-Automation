import { asSystem, one, q, tx, type Row } from './db';
import { activeAbsences, fitsDecision } from './auth';
import { getSettings } from './settings';
import { teams, type Line } from './teams';
import { CLOSED } from './workflow';

const HOUR = 3_600_000;
const span = (h: number) => (h < 48 ? `${Math.floor(h)} hours` : `${Math.floor(h / 24)} days`);

/** Finds what is waiting too long. Only the latest step of a wait is announced, so an old wait does not cause several messages. */
async function find() {
  await tx(async (db) => {
    if (!(await one('select pg_try_advisory_xact_lock(7003) as ok', [], db))!.ok) return;
    const s = await getSettings(db), r = s.reminders;
    if (!r.enabled) return;
    const users = await q('select id, name, role, portfolio from users where active order by name', [], db), away = await activeAbsences(db);
    const rows = await q('select * from tenders where stage <> all($1)', [CLOSED], db);
    const name = (u: Row) => { const a = away.find((x) => x.user_id === u.id); return a ? `${a.stand_in} (for ${u.name})` : u.name; };
    const names = (f: (u: Row) => boolean) => users.filter(f).map(name).join(', ') || 'Nobody has this right. Check Settings';
    const editors = names((u) => s.permissions['tender.edit'].includes(u.role));
    const add = (t: Row, kind: string, step: number, episode: Date, people: string, text: string) => q(`insert into reminders (tender_id, kind, step, episode, people, text) select $1,$2,$3,$4,$5,$6
      where not exists (select 1 from reminders where tender_id = $1 and kind = $2 and episode = $4 and step >= $3) on conflict do nothing`, [t.id, kind, step, episode, people, text], db);
    const now = Date.now();
    for (const t of rows) {
      const waited = (now - +t.stage_since) / HOUR, step = waited >= r.secondHours ? 2 : waited >= r.firstHours ? 1 : 0;
      const kind = t.stage === 'pursuit' && t.pursuit_decision !== 'more_info' ? 'pursuit' : t.stage === 'go_no_go' && t.formal_decision !== 'hold' ? 'formal' : null;
      if (kind && step) await add(t, kind, step, t.stage_since, names((u) => fitsDecision(s, kind, u as any, t)), `${kind === 'pursuit' ? 'Decide: pursue or decline' : 'Decide: Go or No-Go'}. It has waited for ${span(waited)}.`);
      const left = t.closing_at ? (+t.closing_at - now) / HOUR : null;
      if (left !== null && left > 0 && left <= r.closingDays * 24 && !['identified', 'awaiting'].includes(t.stage))
        await add(t, 'closing', left <= 24 ? 2 : 1, t.closing_at, users.filter((u) => u.id === t.responsible_id).map(name)[0] ?? editors, `Closes in ${left < 1 ? 'less than an hour' : span(left)}.`);
    }
    for (const a of await q('select a.*, t.stage from addenda a join tenders t on t.id = a.tender_id where a.reviewed_at is null and t.stage <> all($1)', [CLOSED], db))
      await add({ id: a.tender_id }, 'addendum', 1, a.created_at, editors, 'An addendum has to be read before the work goes on.');
  });
}

/** Sends what is due as one message, so that many reminders never flood the channel. */
async function deliver() {
  const due = await q(`update reminders set status = 'sending', attempts = attempts + 1, next_at = now() + interval '5 minutes' where id in (
    select id from reminders where status in ('queued','sending') and next_at <= now() order by created_at limit 20 for update skip locked) returning *`);
  if (!due.length) return 0;
  const lines: Line[] = [], ids: string[] = [];
  for (const r of due) {
    const t = (await one('select * from tenders where id = $1', [r.tender_id]))!;
    const waits = r.kind === 'closing' ? !['awaiting', ...CLOSED].includes(t.stage) && +(t.closing_at ?? 0) === +r.episode
      : r.kind === 'addendum' ? !!(await one('select 1 from addenda where tender_id = $1 and reviewed_at is null', [t.id])) : +t.stage_since === +r.episode && t.stage === (r.kind === 'pursuit' ? 'pursuit' : 'go_no_go');
    if (!waits) { await q(`update reminders set status = 'dropped' where id = $1`, [r.id]); continue; }
    ids.push(r.id);
    // The channel may have readers who cannot open a confidential tender.
    lines.push({ title: `${t.code} ${t.confidential ? 'Confidential tender' : t.title}`, text: r.text, people: r.people, path: `/tenders/${t.id}`, urgent: r.step > 1 });
  }
  if (!ids.length) return 0;
  const c = teams();
  try {
    await c.send(lines);
    await q(`update reminders set status = 'sent', sent_at = now(), channel = $2, error = null where id = any($1)`, [ids, c.name]);
    return ids.length;
  } catch (e: any) {
    console.error(`[reminders] ${e.message}`);
    await q(`update reminders set status = case when attempts >= 6 then 'failed' else 'queued' end, error = $2, channel = $3, next_at = now() + make_interval(mins => (2 ^ attempts)::int) where id = any($1)`, [ids, e.message, c.name]);
    return 0;
  }
}
export const checkReminders = () => asSystem(async () => { await find(); return deliver(); });
