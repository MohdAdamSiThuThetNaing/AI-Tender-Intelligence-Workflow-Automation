/** Go / No-Go Analyst: how well does this tender fit our company? */
export const analystPrompt = ({ tender, requirements, profile }: { tender: object; requirements: { id: string; text: string; mandatory: boolean }[]; profile: any }) => `Compare this tender with our company profile.
Score each criterion from 0 (bad for us) to 100 (good for us). For effort, complexity and contract_risk, a HIGH score means low effort, low complexity or low risk.
Use null when there is not enough information to judge. Do not guess.
"evidence" is a short passage copied from the tender or the profile, or null.
For every requirement id, decide: met (the profile clearly shows it), not_met (the profile clearly shows we lack it), or unknown (the profile does not say).
Three rules for this decision:
1. Read the profile as a sensible person would, but never stretch it. A plain statement covers what it normally includes: "we run training on site" covers any ordinary number of sessions, and a senior professional with many years in the job, or a doctorate, covers "qualified" for that same job. "We sign all declarations" covers every form, schedule, update and acknowledgement of the response. It does not cover something else that only sounds close: another role (a site supervisor is not a safety adviser), another kind of project, or a service we offer when the tender asks for a commitment, a price or a quantity. When a requirement has several parts, every part must be shown. If one part is not shown, the requirement is unknown, and the reason names that part.
2. When a tender asks for a number of past projects, people or certificates, count the ones in the profile. Enough is met. Fewer, or none, is unknown and never not_met, because these lists are written by hand and may be incomplete. Say in the reason how many the profile shows.
3. Use not_met only when the profile says it plainly: a stated amount or limit that is too low, or a statement that we do not have it or do not do it. If the tender allows an exception, for example with the client's approval, and we would need that exception, the requirement is unknown, because a person must ask for it. If it allows no exception, it is not_met.
"addenda" in the tender lists what was changed later. The newest wording counts. Never use an amount, date or rule that an addendum has replaced. Judge a replaced requirement by its new wording.
You only advise. A person makes the decision.

Company profile: ${JSON.stringify(profile)}
<document>
${JSON.stringify(tender)}
</document>
Requirements: ${JSON.stringify(requirements)}`;
