import { CATEGORIES } from '../ai/types';
import type { User } from '../auth';
import { score } from '../assess';
import { buildDates, tenderText } from '../samples';
import { getSettings } from '../settings';
import { AGENTS, type AgentId } from './registry';
import { agentAi, track } from './run';

const REQS = [{ id: 'r1', text: 'Tenderers must hold ISO 9001 quality management certification.', mandatory: true }, { id: 'r2', text: 'Tenderers must hold a current builder licence for construction work.', mandatory: true }];
/** Lets one agent work on an invented example. Nothing is registered and no tender is changed. */
export async function testAgent(agent: AgentId, user: User): Promise<[string, string][]> {
  const s = await getSettings(), p = agentAi(agent, s), d = buildDates();
  return track(agent, { label: `Test of the ${AGENTS[agent].name}`, userId: user.id, test: true }, async (note) => {
    note({ summary: '', provider: p.name });
    let out: [string, string][];
    if (agent === 'watcher') {
      const a = await p.analyse({ filename: 'Example.eml', portfolios: s.profile.portfolios, text: tenderText({ title: 'Example River Flood Study', ref: 'EX-100', client: 'Example Council', close: d.close, today: d.today, location: 'Queensland', type: 'Flood study', scope: 'Model flood behaviour.', deliverables: ['Flood model'], must: REQS.map((r) => r.text), evaluation: ['Method 60%', 'Price 40%'], submit: 'Upload to the portal.' }).join('\n') });
      const f = a.opportunities[0]?.fields;
      out = [['Kind of file', CATEGORIES[a.category]], ['Title', f?.title.value ?? 'Not found'], ['Client', f?.client.value ?? 'Not found'], ['Closing', f?.closing.value?.replace('T', ' ') ?? 'Not found'], ['Requirements found', `${a.opportunities[0]?.requirements.length ?? 0} of ${REQS.length}`]];
    } else if (agent === 'analyst') {
      const closing_at = new Date(Date.now() + 27 * 86_400_000);
      const j = await p.judge({ tender: { title: 'Example River Flood Study', client: 'Example Council', location: 'Queensland', project_type: 'Flood study', scope: 'Model flood behaviour and recommend measures.', closing: closing_at }, requirements: REQS, profile: s.profile });
      const r = score(j, { closing_at } as any, REQS.map((x) => ({ ...x, status: j.requirements.find((y) => y.id === x.id)?.status ?? 'unknown' })) as any, s);
      const word = { met: 'Met', not_met: 'Not met', unknown: 'To check' } as Record<string, string>;
      out = [['Advice', r.recommendation], ['Score', r.score === null ? 'Not enough information' : String(r.score)], ...REQS.map((x) => [x.text, word[j.requirements.find((y) => y.id === x.id)?.status ?? 'unknown']] as [string, string])];
    } else if (agent === 'improver') out = [['Result', p.isAi ? 'This agent tests the other agents. Start a check under Evals and prompts.' : 'This agent needs AI. AI is off now.']];
    else if (!p.answer) out = [['Result', 'While AI is off, the Assistant answers only a few fixed questions, straight from the database.']];
    else {
      const question = 'When does the Example River Flood Study close?';
      const a = await p.answer({ question, history: [], today: new Date().toISOString().slice(0, 10), sources: [{ id: 'S1', label: 'Example register entry', text: `Example River Flood Study. Client: Example Council. Closing: ${d.close} at 2:00 pm AEST.` }] });
      out = [['Question', question], ['Answer', a.answer], ['Sources used', a.sources.includes('S1') ? '1 of 1' : 'None']];
    }
    note({ summary: out.slice(0, 2).map(([k, v]) => `${k}: ${v}`).join('. ').slice(0, 300) });
    return out;
  });
}
