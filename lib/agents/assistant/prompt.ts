import type { Source } from '../../ai/types';

/** Tender Assistant: answer only from the sources that the code collected for this person. */
export const assistantPrompt = ({ question, history, sources, today }: { question: string; history: { role: string; text: string }[]; sources: Source[]; today: string }) => `Answer the question using only the numbered sources. Today is ${today}.
Put the id of every source you used in "sources". If the sources do not contain the answer, say so plainly and return no sources.
Be brief. Write plain sentences or short lines starting with "- ". Do not write source ids in the answer text.

Earlier messages: ${JSON.stringify(history.slice(-6))}
<document>
${sources.map((s) => `[${s.id}] ${s.label}\n${s.text}`).join('\n\n')}
</document>
Question: ${question}`;
