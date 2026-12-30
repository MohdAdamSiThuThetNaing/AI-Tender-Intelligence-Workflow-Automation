import { readDate } from './ai/rules';

const DATE = /\b\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+20\d\d\b/gi;
const CLOSES = /\bclosing (?:date|time)|\bclos(?:es?|ing)\b|\b(?:tenders?|proposals?|responses?|submissions?|offers?|bids?|quotations?)\b.{0,60}\b(?:due|received|lodged|submitted|returned)\b/i;
const OTHER = /question|enquir|inquir|clarif|briefing|site (?:visit|inspection)|earlier|previous|original|instead|in place of|replac|no longer|extended from|valid|addend/i;

export type Stated = { value: string; quote: string };
/** Every closing date that a tender document states, read by plain code. It is a check on the AI, which returns only one date. */
export function closingDates(text: string): Stated[] {
  const flat = text.replace(/\[\[page \d+\]\]/g, ' ').replace(/\s+/g, ' '), hits = [...flat.matchAll(DATE)];
  return hits.flatMap((m, i) => {
    const from = Math.max(i ? hits[i - 1].index + hits[i - 1][0].length : 0, m.index - 110), before = flat.slice(from, m.index).split(/\.\s+(?=[A-Z])/).pop()!;
    if (!CLOSES.test(before) || OTHER.test(before)) return [];
    const after = flat.slice(m.index, Math.min(hits[i + 1]?.index ?? flat.length, m.index + 60)).match(/^.*?20\d\d(?:,?\s*(?:at|by)?\s*\d{1,2}(?:[:.]\d\d)?\s*(?:am|pm)?(?:\s+[A-Z]{3,4}\b)?)?/i)![0];
    const value = readDate(after), start = before.search(CLOSES);
    return value ? [{ value, quote: (before.slice(start) + after).trim() }] : [];
  });
}
/** Another closing date than the one that was read, or null. A date without a time is not another date. */
export const otherClosing = (read: string, texts: string[]) =>
  texts.flatMap(closingDates).find((x) => x.value.slice(0, 10) !== read.slice(0, 10) || (x.value.length > 10 && read.length > 10 && x.value !== read)) ?? null;
