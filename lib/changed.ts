import { q, type Db, type Row } from './db';
import { LISTS } from './ai/types';
import { addendumNo } from './match';

const COMMON = /^(parts?|criteri(a|on)|weights?|milestones?|dates?|closing|maximum|minimum|overall|target|limit|deadline)$/i;
const codes = (s: string): string[] => s.match(/\b[A-Z]{1,3}\d{1,2}\b/g) ?? [];
const words = (s: string) => (s.toLowerCase().match(/[a-z]{5,}/g) ?? []).filter((w) => !COMMON.test(w));
const has = (text: string, part: string) => new RegExp(`(?<![\\w.,])${part.trim().replace(/\.$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?!\\w)`, 'i').test(text);

/** Whether a list entry still states what this change replaces: the old wording is in it, and it is about the same thing ("D3", "methodology"). */
export function outdated(text: string, a: { what?: string; before?: string | null }) {
  if (!a.what || !a.before || !has(text, a.before)) return false;
  const c = codes(text), named = codes(a.what).filter((x) => /^D/.test(x));
  if (c.length && named.length) return named.some((x) => c.includes(x));
  const w = words(text);
  return words(a.what).some((x) => w.includes(x));
}

/** The lists of a tender as read, with "now" on each entry that an addendum changed. The document's own words are kept. */
export function withChanges(lists: Row, addenda: Row[]): Row {
  const all = addenda.map((x, i) => ({ x, no: addendumNo('', x.filename) ?? i + 1 })).sort((a, b) => a.no - b.no)
    .flatMap(({ x }) => x.items.filter((i: any) => i.list === 'amendment').map((i: any) => ({ ...i, file: x.filename })));
  return Object.fromEntries(Object.entries(lists ?? {}).map(([l, items]) => [l, !(LISTS as readonly string[]).includes(l) ? items : (items as any[]).map((it) => {
    let now: { after: string; file: string } | undefined;
    for (const a of all) if (it.filename !== a.file && (outdated(it.text, a) || (now && a.before && has(now.after, a.before) && outdated(`${it.text} ${now.after}`, a)))) now = { after: a.after, file: a.file };
    return now ? { ...it, now } : it;
  })]));
}
export const currentLists = async (t: Row, db?: Db) => withChanges(t.lists, await q('select filename, items from addenda where tender_id = $1 order by created_at', [t.id], db));
export const listText = (x: any): string => (x.now ? `${x.text} [changed by an addendum, now: ${x.now.after}]` : x.text);
