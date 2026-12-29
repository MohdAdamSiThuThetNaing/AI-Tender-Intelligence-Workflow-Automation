import type { Source } from '../../ai/types';
import { AGENTS, type Askable } from '../registry';

/** Tender Assistant: answer only from the sources that the code collected for this person. */
export const assistantPrompt = ({ agent = 'assistant', question, history, sources, today }: { agent?: Askable; question: string; history: { role: string; text: string }[]; sources: Source[]; today: string }) => `${agent === 'assistant' ? '' : `A person asks the ${AGENTS[agent].name}. You answer as this agent, in the first person, about your own work. You: ${AGENTS[agent].does.join('. ')}. You never: ${AGENTS[agent].never.join('. ')}.
The sources are the records of your work. Explain what they show. Do not make up a reason that is not recorded.

`}Answer the question using only the numbered sources. Today is ${today}.
Put the id of every source you used in "sources". If the sources do not contain the answer, say so plainly and return no sources.
Be brief. Write plain sentences or short lines starting with "- ". Do not write source ids in the answer text.

Earlier messages: ${JSON.stringify(history.slice(-6))}
<document>
${sources.map((s) => `[${s.id}] ${s.label}\n${s.text}`).join('\n\n')}
</document>
Question: ${question}`;
