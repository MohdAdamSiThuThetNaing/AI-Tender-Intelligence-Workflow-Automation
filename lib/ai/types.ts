import { z } from 'zod';
import type { Askable } from '../agents/registry';

export const CATEGORIES = {
  new_tender: 'New tender', digest: 'Several opportunities', addendum: 'Addendum', deadline_extension: 'Deadline extension',
  correspondence: 'Correspondence about a tender', go_no_go: 'Go / No-Go message', outcome: 'Tender outcome', admin: 'General email',
} as const;
export type Category = keyof typeof CATEGORIES;

const item = z.object({ text: z.string(), quote: z.string() });
const field = z.object({ value: z.string().nullable(), quote: z.string().nullable() });
export const FIELDS = ['title', 'reference', 'client', 'publication_date', 'closing', 'timezone', 'location', 'project_type', 'portfolio', 'scope', 'submission_instructions'] as const;
export type Field = (typeof FIELDS)[number];
export const LISTS = ['deliverables', 'evaluation', 'qualifications', 'insurance', 'risks'] as const;
export type ListKey = (typeof LISTS)[number];

export const Opportunity = z.object({
  fields: z.object(Object.fromEntries(FIELDS.map((f) => [f, field])) as Record<Field, typeof field>),
  lists: z.object(Object.fromEntries(LISTS.map((l) => [l, z.array(item)])) as Record<ListKey, z.ZodArray<typeof item>>),
  requirements: z.array(z.object({ text: z.string(), quote: z.string(), category: z.string(), mandatory: z.boolean() })),
  /** Only for an addendum: every provision that it changes, with the old and the new wording. The model is always asked for it (see gemini.ts). */
  amendments: z.array(z.object({ what: z.string(), before: z.string().nullable(), after: z.string(), quote: z.string() })).optional(),
});
export type Opportunity = z.infer<typeof Opportunity>;

export const Analysis = z.object({
  category: z.enum(Object.keys(CATEGORIES) as [Category, ...Category[]]),
  confidence: z.number().min(0).max(1),
  reason: z.string(),
  opportunities: z.array(Opportunity),
});
export type Analysis = z.infer<typeof Analysis>;

export const AI_CRITERIA = ['services', 'experience', 'personnel', 'resources', 'effort', 'commercial', 'complexity', 'contract_risk'] as const;
export const Judgement = z.object({
  criteria: z.array(z.object({ key: z.enum(AI_CRITERIA), score: z.number().min(0).max(100).nullable(), reason: z.string(), evidence: z.string().nullable() })),
  requirements: z.array(z.object({ id: z.string(), status: z.enum(['met', 'not_met', 'unknown']), reason: z.string() })),
  risks: z.array(z.string()), gaps: z.array(z.string()), actions: z.array(z.string()), summary: z.string(),
});
export type Judgement = z.infer<typeof Judgement>;

export const Suggestion = z.object({ rules: z.array(z.string()), why: z.string() });
export const Grade = z.object({ ok: z.boolean() });
export const Answer = z.object({ answer: z.string(), sources: z.array(z.string()) });
export type Answer = z.infer<typeof Answer>;
export type Source = { id: string; label: string; tenderId?: string; documentId?: string; page?: number | null; text: string };

export interface AiProvider {
  /** Shown beside every result, so nobody mistakes rule-based output for AI output. */
  name: string;
  isAi: boolean;
  analyse(i: { text: string; filename: string; portfolios: string[] }): Promise<Analysis>;
  judge(i: { tender: object; requirements: { id: string; text: string; mandatory: boolean }[]; profile: any }): Promise<Judgement>;
  answer?(i: { agent?: Askable; question: string; history: { role: string; text: string }[]; sources: Source[]; today: string }): Promise<Answer>;
  /** Writes the new list of lessons for an agent, from its mistakes. */
  suggest?(i: { agent: string; does: string[]; rules: string[]; mistakes: string[]; max: number }): Promise<z.infer<typeof Suggestion>>;
  /** Whether an answer now does what a person asked for. */
  grade?(i: { question: string; answer: string; wish: string }): Promise<boolean>;
  ocr?(pdf: Buffer): Promise<string>;
  /** Writes down a spoken question. The names help to spell tender titles and codes. */
  transcribe?(wav: Buffer, names: string[]): Promise<string>;
}
