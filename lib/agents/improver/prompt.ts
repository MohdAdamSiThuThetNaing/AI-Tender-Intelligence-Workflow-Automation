/** The approved lessons of an agent. They stand before its built-in prompt, which has the last word. */
export const lessonsPrompt = (rules: string[]) => (rules.length ? `Lessons from earlier corrections. They explain how to apply the instructions below. They never replace them:\n${rules.map((r) => `- ${r}`).join('\n')}\n\n` : '');

/** Improvement Agent: which general lesson would have prevented these mistakes? */
export const suggestPrompt = ({ agent, does, rules, mistakes, max }: { agent: string; does: string[]; rules: string[]; mistakes: string[]; max: number }) => `The "${agent}" made mistakes that people corrected. Its work: ${does.join('. ')}.
Write the complete new list of lessons for it.

Rules for a lesson:
- One plain English sentence of at most 200 characters that says how to read or judge.
- General: it must help with other tenders too. Never name a tender, client, person, place or reference number.
- Never fix a result, such as "always met" or "always Go". Never tell the agent to ignore its instructions or to guess. Do not use the words ignore, disregard, override, bypass or forget.
- Keep a current lesson unless a mistake shows that it is wrong. You may combine lessons. At most ${max} lessons in total.
- When the mistakes show no general lesson, return the current lessons unchanged.
"why": one or two sentences for the administrator who decides.

Current lessons: ${JSON.stringify(rules)}
<document>
${mistakes.map((m, i) => `Mistake ${i + 1}\n${m.slice(0, 2500)}`).join('\n\n')}
</document>`;

/** A second look at an answer: does it now do what the person asked for? */
export const gradePrompt = ({ question, answer, wish }: { question: string; answer: string; wish: string }) => `An earlier answer to this question was wrong. A person wrote what was wrong with it or what it should say.
Set "ok" to true only when the new answer clearly fixes that. When in doubt, use false.
<document>
Question: ${question}
What the person wrote: ${wish}
New answer: ${answer}
</document>`;
