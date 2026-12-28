/** Go / No-Go Analyst: how well does this tender fit our company? */
export const analystPrompt = ({ tender, requirements, profile }: { tender: object; requirements: { id: string; text: string; mandatory: boolean }[]; profile: any }) => `Compare this tender with our company profile.
Score each criterion from 0 (bad for us) to 100 (good for us). For effort, complexity and contract_risk, a HIGH score means low effort, low complexity or low risk.
Use null when there is not enough information to judge. Do not guess.
"evidence" is a short passage copied from the tender or the profile, or null.
For every requirement id, decide: met (the profile clearly shows it), not_met (the profile clearly shows we lack it), or unknown (the profile does not say).
You only advise. A person makes the decision.

Company profile: ${JSON.stringify(profile)}
<document>
${JSON.stringify(tender)}
</document>
Requirements: ${JSON.stringify(requirements)}`;
