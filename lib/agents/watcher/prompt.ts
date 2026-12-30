import { CATEGORIES } from '../../ai/types';

/** Tender Watcher: what kind of file is this, and which facts does it state? */
export const watcherPrompt = ({ text, filename, portfolios }: { text: string; filename: string; portfolios: string[] }) => `Classify this file and extract tender information.

Categories: ${Object.entries(CATEGORIES).map(([k, v]) => `${k} = ${v}`).join('; ')}.
- digest: the email lists two or more separate opportunities. Return one entry in "opportunities" for EACH of them.
- addendum / deadline_extension: changes a tender that was already issued. Return ONE opportunity that identifies the tender (title, reference, client) and contains only the information this document states, including any new closing date. "closing" must be the NEW closing date, never the old one.
  In "amendments", return one entry for EVERY provision that it changes: dates, times, amounts, fee limits, percentages, weights, scope, quantities, milestones and rules. A table row that changes two things gives two entries. "what" names the provision, "before" is the old wording (null when it is not stated), "after" is the new wording with its numbers, and "quote" is copied from the new wording. Leave out what stays the same.
  In "requirements", return the new or changed rules in their new form, with their numbers, such as a new fee limit. "Revise your programme" is not a requirement.
- For every other category, "amendments" is an empty list.
- outcome, go_no_go, correspondence: return ONE opportunity with only the identifying fields.
- admin: return no opportunities.

Rules:
- Every value needs a "quote": a short passage copied exactly from the document, character for character. No quote means value null.
- closing: local date and time as YYYY-MM-DDTHH:MM, or YYYY-MM-DD when no time is stated. publication_date: YYYY-MM-DD.
- timezone: an IANA name such as Australia/Brisbane, only when the document states a timezone or a city that settles it.
- portfolio: the best match from ${JSON.stringify(portfolios)}, with a quote that supports it, or null.
- scope: a summary of two or three sentences, with one supporting quote.
- requirements: things a tenderer must have, hold, accept or submit. The file format, file size and place of the response belong only in submission_instructions. mandatory is true only when the wording makes it compulsory. category: eligibility, insurance, experience, document or other.
  A general term that every tenderer accepts by responding, such as one supplier being responsible for the whole contract and its subcontractors, is not a requirement. Put it in "risks".
- risks: contract or commercial terms that could hurt the tenderer, and such general terms.

File name: ${filename}
<document>
${text.slice(0, 400_000)}
</document>`;
