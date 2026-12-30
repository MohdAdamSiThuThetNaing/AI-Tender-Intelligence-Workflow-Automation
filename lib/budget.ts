import { allRows, one, type Db } from './db';
import { getSettings } from './settings';

/** What the AI cost this month, estimated from counted tokens and the prices in the settings. The month follows the default timezone. */
export async function spending(db?: Db) {
  const s = await getSettings(db), { monthlyLimit, inputPrice, outputPrice } = s.budget;
  const r = (await allRows(db, () => one(`select coalesce(sum(tokens_in), 0)::float as i, coalesce(sum(tokens_out), 0)::float as o from agent_runs where started_at >= date_trunc('month', now() at time zone $1) at time zone $1`, [s.general.defaultTimezone], db)))!;
  const cost = (r.i * inputPrice + r.o * outputPrice) / 1_000_000, share = monthlyLimit > 0 ? cost / monthlyLimit : null;
  return { cost, limit: monthlyLimit, share, in: r.i as number, out: r.o as number, over: !!process.env.GEMINI_API_KEY && share !== null && share >= 1 };
}
/** Work that already runs is finished, so the real cost can end a little above the limit. */
export const overBudget = async (db?: Db) => !!process.env.GEMINI_API_KEY && (await getSettings(db)).budget.monthlyLimit > 0 && (await spending(db)).over;
