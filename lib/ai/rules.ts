import { FIELDS, LISTS, type AiProvider, type Analysis, type Category, type Field, type Judgement, type ListKey, type Opportunity } from './types';

/**
 * Used only when no Gemini key is set. It reads labelled lines such as "Closing date: ..." and bullet lists.
 * It is not AI: it understands far less, and the app labels its results "Rules, no AI".
 */
const LABELS: Record<Exclude<Field, 'portfolio'>, RegExp> = {
  title: /^(?:tender |project |contract )?(?:title|name)$/i,
  reference: /^(?:(?:tender|contract|rf[tqp]) )?(?:reference|ref|number|no\.?|reference number|id)$/i,
  client: /^(?:client|issued by|issuing (?:organisation|authority)|organisation|principal|agency)$/i,
  publication_date: /^(?:publication date|published|issue date|date issued|release date)$/i,
  closing: /^(?:new |revised |extended |amended )?(?:closing|submission|tender closing) ?(?:date|time|date and time|deadline)?$|^closes$|^deadline$/i,
  timezone: /^time ?zone$/i,
  location: /^(?:project )?location$|^site$/i,
  project_type: /^(?:project|contract) type$|^category$/i,
  scope: /^(?:scope|scope of (?:work|works|services)|description|summary)$/i,
  submission_instructions: /^(?:submission(?: instructions| method)?|how to submit|lodgement)$/i,
};
const SECTIONS: [RegExp, ListKey | 'requirements' | 'optional'][] = [
  [/mandatory (?:requirements|criteria)|conditions of participation/i, 'requirements'], [/desirable|optional requirements/i, 'optional'],
  [/deliverables/i, 'deliverables'], [/evaluation|selection criteria/i, 'evaluation'], [/qualifications|experience required/i, 'qualifications'],
  [/insurance/i, 'insurance'], [/risks|contract (?:terms|conditions)|special conditions/i, 'risks'],
];
const MONTHS = 'january february march april may june july august september october november december'.split(' ');
const TZ: [RegExp, string][] = [[/\bAEST\b|brisbane|queensland/i, 'Australia/Brisbane'], [/\bAEDT\b|sydney|new south wales/i, 'Australia/Sydney'], [/melbourne|victoria/i, 'Australia/Melbourne'], [/\bAWST\b|perth/i, 'Australia/Perth'], [/\bACST\b|adelaide/i, 'Australia/Adelaide'], [/\bNZ[SD]T\b|auckland/i, 'Pacific/Auckland'], [/\bICT\b|bangkok/i, 'Asia/Bangkok']];

export function readDate(s: string): string | null {
  const iso = s.match(/(\d{4})-(\d\d)-(\d\d)/);
  const named = s.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(\d{4})/i);
  let d: string | null = null;
  if (iso) d = iso[0];
  else if (named) { const m = MONTHS.findIndex((x) => x.startsWith(named[2].toLowerCase().slice(0, 3))); if (m >= 0) d = `${named[3]}-${String(m + 1).padStart(2, '0')}-${named[1].padStart(2, '0')}`; }
  if (!d) return null;
  const t = s.match(/(\d{1,2})[:.](\d\d)\s*(am|pm)?/i) ?? s.match(/\b(\d{1,2})()\s*(am|pm)\b/i);
  if (!t) return d;
  let h = +t[1]; if (/pm/i.test(t[3] ?? '') && h < 12) h += 12; if (/am/i.test(t[3] ?? '') && h === 12) h = 0;
  return `${d}T${String(h).padStart(2, '0')}:${t[2] || '00'}`;
}

function read(text: string, portfolios: string[]): Opportunity {
  const o: Opportunity = {
    fields: Object.fromEntries(FIELDS.map((f) => [f, { value: null, quote: null }])) as Opportunity['fields'],
    lists: Object.fromEntries(LISTS.map((l) => [l, []])) as unknown as Opportunity['lists'], requirements: [],
  };
  let section: string | null = null;
  let last: Field | null = null; // a long value can continue on the next line
  // PDF text can lose line breaks, so also break before bullets and known labels.
  for (const raw of text.split(/\n|(?=\s[•\u2022]\s)/)) {
    const line = raw.trim();
    if (!line) continue;
    const bullet = line.match(/^(?:[-*•\u2022]|\d+[.)])\s+(.+)/);
    if (bullet && section) {
      const it = bullet[1].trim();
      if (section === 'requirements' || section === 'optional')
        o.requirements.push({ text: it, quote: it, mandatory: section === 'requirements', category: /insur/i.test(it) ? 'insurance' : /licen|certif|iso|regist/i.test(it) ? 'eligibility' : /provide|submit|form|schedule|statement/i.test(it) ? 'document' : 'other' });
      else o.lists[section as ListKey].push({ text: it, quote: it });
      continue;
    }
    const kv = line.replace(/^(?:[-*•]|\d+[.)])\s+/, '').match(/^([A-Za-z ./]{2,40}?)\s*:\s*(.*)$/);
    const sec = SECTIONS.find(([re]) => re.test(kv ? kv[1] : line));
    if (sec && (!kv || !kv[2]) && line.length < 60) { section = sec[1]; last = null; continue; }
    if (!kv || !kv[2]) {
      const f = last && o.fields[last];
      if (f?.value && !/[.!?]$/.test(f.value) && !/^\[\[page/.test(line)) { f.value += ` ${line}`; f.quote += ` ${line}`; }
      continue;
    }
    section = null; last = null;
    for (const [f, re] of Object.entries(LABELS) as [Field, RegExp][]) {
      if (!re.test(kv[1].trim()) || o.fields[f].value) continue;
      let v: string | null = kv[2].trim();
      if (f === 'closing') {
        v = readDate(v);
        const tz = TZ.find(([r]) => r.test(kv[2]));
        if (tz && !o.fields.timezone.value) o.fields.timezone = { value: tz[1], quote: line };
      } else if (f === 'publication_date') v = readDate(v)?.slice(0, 10) ?? null;
      else if (f === 'timezone') v = TZ.find(([r]) => r.test(v!))?.[1] ?? null;
      if (v) { o.fields[f] = { value: v, quote: line }; if (f === 'scope' || f === 'submission_instructions') last = f; }
      break;
    }
  }
  const s = o.fields.scope, t = o.fields.title;
  const p = portfolios.find((x) => new RegExp(`\\b${x.replace(/[^a-z ]/gi, '')}`, 'i').test(`${t.value} ${s.value} ${o.fields.project_type.value}`));
  if (p) o.fields.portfolio = { value: p, quote: [t, s, o.fields.project_type].find((x) => x.value?.toLowerCase().includes(p.toLowerCase()))?.quote ?? null };
  return o;
}

function classify(head: string, count: number): [Category, string] {
  if (count > 1) return ['digest', `Found ${count} separate opportunities.`];
  if (/unsuccessful|been awarded|successful tenderer|outcome of (?:the )?tender|contract award/i.test(head)) return ['outcome', 'Wording about a tender result.'];
  if (/addendum|addenda|amendment/i.test(head)) return ['addendum', 'Mentions an addendum or amendment.'];
  if (/extension|extended closing|closing date (?:has been )?(?:extended|changed)/i.test(head)) return ['deadline_extension', 'Mentions a changed closing date.'];
  if (/go ?\/ ?no-?go/i.test(head)) return ['go_no_go', 'Mentions a Go / No-Go decision.'];
  if (/^subject: *(?:re|fwd?):/im.test(head)) return ['correspondence', 'A reply in an existing conversation.'];
  return ['new_tender', 'Contains the details of an opportunity.'];
}

const stem = (s: string) => new Set((s.toLowerCase().match(/[a-z]{4,}/g) ?? []).map((w) => w.replace(/(?:ing|ment|al|s)$/, '')).filter((w) => !['must', 'with', 'have', 'hold', 'current', 'provide', 'tenderer', 'minimum', 'evidence', 'least', 'system', 'manage', 'servic'].includes(w)));
const overlap = (a: string, b: string) => { const x = stem(a), y = stem(b); let n = 0; for (const w of x) if (y.has(w)) n++; return x.size ? n / x.size : 0; };
const dollars = (s: string) => { const m = s.match(/\$\s*([\d.,]+)\s*(m\b|million)?/i); return m ? +m[1].replace(/,/g, '') * (m[2] ? 1e6 : 1) : null; };

export const rules: AiProvider = {
  name: 'Rules, no AI', isAi: false,

  async analyse({ text, portfolios }): Promise<Analysis> {
    const starts = [...text.matchAll(/^.*?\b(?:tender |project |contract )?title\s*:/gim)].map((m) => m.index!);
    const parts = starts.length > 1 ? starts.map((s, i) => text.slice(s, starts[i + 1])) : [text];
    const opportunities = parts.map((p) => read(p, portfolios)).filter((o) => o.fields.title.value || o.fields.reference.value);
    if (!opportunities.length) return { category: 'admin', confidence: 0.5, reason: 'No tender details were found.', opportunities: [] };
    const [category, reason] = classify(text.slice(0, 1500), opportunities.length);
    return { category, reason, confidence: 0.6, opportunities };
  },

  async judge({ tender, requirements, profile }): Promise<Judgement> {
    const t = tender as any;
    const about = `${t.title} ${t.scope ?? ''} ${t.lists?.deliverables?.map((d: any) => d.text).join(' ') ?? ''}`;
    const best = (list: string[]) => list.map((s) => [s, overlap(s, about)] as const).sort((a, b) => b[1] - a[1])[0];
    const crit = (key: any, list: string[]) => { const b = best(list); return b ? { key, score: Math.round(30 + 70 * Math.min(1, b[1])), reason: b[1] ? `Closest match in our profile: ${b[0]}` : 'No matching words in our profile.', evidence: b[1] ? b[0] : null } : { key, score: null, reason: 'The profile is empty.', evidence: null }; };
    const none = (key: any) => ({ key, score: null, reason: 'Needs AI or a person to judge.', evidence: null });
    const held = [...profile.certifications, ...profile.insurance, ...profile.personnel, ...profile.projects, ...profile.services];
    return {
      criteria: [crit('services', profile.services), crit('experience', profile.projects), none('personnel'), none('resources'), none('effort'), none('commercial'), none('complexity'), none('contract_risk')],
      requirements: requirements.map((r) => {
        const no = profile.notes.split(/[.;]/).find((n: string) => /\b(?:not|no)\b/i.test(n) && overlap(n, r.text) >= 0.25);
        if (no) return { id: r.id, status: 'not_met', reason: `Our profile says: ${no.trim()}.` };
        const hit = held.find((h: string) => overlap(h, r.text) >= 0.6);
        if (!hit) return { id: r.id, status: 'unknown', reason: 'Our profile does not mention this.' };
        const need = dollars(r.text), have = dollars(hit);
        if (need && have && have < need) return { id: r.id, status: 'not_met', reason: `Our profile shows less than required: ${hit}.` };
        return { id: r.id, status: 'met', reason: `Our profile lists: ${hit}.` };
      }),
      risks: (t.lists?.risks ?? []).map((r: any) => r.text), gaps: [], actions: [], summary: '',
    };
  },
};
