/**
 * The four agents. Each has one job, its own prompt (in its folder), its own model and its own switch.
 * They never call each other: they work through the database and the job queue, so one can stop without the others.
 * None of them decides, moves a tender to another stage or sends anything. Safe to import in the browser.
 */
export const AGENTS = {
  watcher: {
    name: 'Tender Watcher', short: 'Finds and reads tenders', starts: 'When an email or a file arrives',
    does: ['Reads email, PDF, Word, Excel and ZIP files', 'Tells tenders, addenda and ordinary email apart', 'Registers a tender, or adds the information to the tender it belongs to'],
    never: ['Scores a tender', 'Keeps a value whose quote is not in the document', 'Chooses when two sources disagree. Only an addendum may replace the closing date'],
    jobs: ['intake'],
  },
  analyst: {
    name: 'Go / No-Go Analyst', short: 'Compares a tender with our company', starts: 'When the Watcher has registered a tender, or its details change',
    does: ['Judges 11 criteria against the company profile', 'Checks each requirement: met, not met or to check', 'Lists risks, gaps and what to do next'],
    never: ['Makes the Pursue or Go decision', 'Adds up the score. The code does that', 'Gives Go when a mandatory requirement is not met'],
    jobs: ['assess'],
  },
  assistant: {
    name: 'Tender Assistant', short: 'Answers questions', starts: 'When a person asks',
    does: ['Answers about one tender or the whole register', 'Shows the sources of each answer', 'Says so when it finds no source'],
    never: ['Changes a tender', 'Uses a tender that the person may not see', 'Answers from general knowledge'],
    jobs: [],
  },
  improver: {
    name: 'Improvement Agent', short: 'Learns from corrections', starts: 'By itself, after three new corrections of the same agent and at most once a day',
    does: ['Collects what people corrected', 'Writes short lessons for the other three agents', 'Tests the lessons on those corrections and on fixed examples'],
    never: ['Uses a lesson before an administrator approves it', 'Changes the built-in prompts, the score or the permissions', 'Suggests a lesson that breaks something that worked'],
    jobs: [],
  },
} as const;
export type AgentId = keyof typeof AGENTS;
/** The agents that a person can put a question to. */
export const ASKABLE = ['assistant', 'watcher', 'analyst'] as const satisfies readonly AgentId[];
export type Askable = (typeof ASKABLE)[number];
export const AGENT_IDS = Object.keys(AGENTS) as AgentId[];
