import { asSystem, one, type Row } from './db';
import type { Settings } from './settings';

/** The cost of a bid from the hours that a person estimated. Nothing is guessed: without hours there is no cost. */
export function bidCost(t: Row, s: Settings, won: number, lost: number) {
  const { hourlyRate, currency } = s.bidding, hours = t.bid_hours === null ? null : Number(t.bid_hours), value = t.bid_value === null ? null : Number(t.bid_value);
  const cost = hours === null || !hourlyRate ? null : Math.round(hours * hourlyRate), decided = won + lost;
  const rate = decided >= 5 ? won / decided : null; // fewer results say nothing about the next one
  return { hours, value, currency, hourlyRate, cost, share: cost !== null && value ? cost / value : null, winRate: rate, perWin: cost !== null && rate ? Math.round(cost / rate) : null, decided };
}
export const record = async () => (await asSystem(() => one<{ won: number; lost: number }>(`select count(*) filter (where stage = 'won')::int as won, count(*) filter (where stage = 'lost')::int as lost from tenders`)))!;
