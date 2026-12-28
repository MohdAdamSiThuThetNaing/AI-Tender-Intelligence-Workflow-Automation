/** The screens say "AI" and never name the model or the supplier. The exact model stays in the database, for tracing a result. */
export const plain = (t?: string | null) => (t ?? '').replace(/Gemini \([^)]*\)/g, 'AI').replace(/The Gemini usage limit/g, 'The AI usage limit').replace(/Gemini error/g, 'AI service error').replace(/\b(models\/)?gemini-[\w.-]*\w/gi, 'the AI model').replace(/\bGemini\b/g, 'The AI service');
/** Errors of the AI service are temporary, so the work is tried again. */
export const isAiError = (e: any) => /AI service|AI usage limit/.test(e?.message ?? '');
/** "first to last" of a page, or one word when both are the same. */
export const range = (a: string, b: string) => (a === b ? a : `${a} to ${b}`);
