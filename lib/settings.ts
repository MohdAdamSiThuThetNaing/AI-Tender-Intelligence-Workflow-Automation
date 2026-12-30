import { z } from 'zod';
import { q, type Db } from './db';

export const ROLES = ['administrator', 'portfolio_leader', 'tender_coordinator', 'project_manager', 'reviewer', 'executive'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = {
  administrator: 'Administrator', portfolio_leader: 'Portfolio Leader', tender_coordinator: 'Tender Coordinator',
  project_manager: 'Project Manager', reviewer: 'Reviewer', executive: 'Executive',
};

export const PERMISSIONS = {
  'tender.create': 'Add tenders and upload documents',
  'tender.edit': 'Edit details, assign staff and manage folders',
  'pursuit.decide': 'Make the initial Pursue / Decline decision',
  'formal.decide': 'Make the formal Go / No-Go decision',
  'proposal.edit': 'Work on compliance and proposal preparation',
  'submission.record': 'Record a submission',
  'outcome.record': 'Record Won / Lost / Withdrawn',
  'tender.confidential': 'See confidential tenders',
  'register.sync': 'Import the Excel register and resolve conflicts',
  'settings.manage': 'Change settings',
} as const;
export type Permission = keyof typeof PERMISSIONS;

const roleList = z.array(z.enum(ROLES));
export const CRITERIA = {
  services: 'Fit with our services', experience: 'Relevant past projects', personnel: 'People and expertise',
  eligibility: 'Mandatory requirements', resources: 'Resource availability', effort: 'Proposal effort',
  commercial: 'Commercial attractiveness', complexity: 'Delivery complexity', contract_risk: 'Contract and commercial risk',
  gaps: 'Capability gaps', time: 'Time before closing',
} as const;
export type Criterion = keyof typeof CRITERIA;
const criterionKeys = Object.keys(CRITERIA) as [Criterion, ...Criterion[]];

const agent = z.object({ enabled: z.boolean(), model: z.string().trim().max(80).regex(/^([a-zA-Z0-9][a-zA-Z0-9.\-]*)?$/, 'Write only the model name.') });
export const SCHEMAS = {
  agents: z.object({ watcher: agent, analyst: agent, assistant: agent, improver: agent }),
  permissions: z.object(Object.fromEntries(Object.keys(PERMISSIONS).map((k) => [k, roleList])) as Record<Permission, typeof roleList>),
  scoring: z.object({
    weights: z.object(Object.fromEntries(criterionKeys.map((k) => [k, z.number().min(0).max(100)])) as Record<Criterion, z.ZodNumber>),
    goAt: z.number().min(0).max(100), holdAt: z.number().min(0).max(100), comfortableDays: z.number().min(1).max(120),
  }).refine((s) => s.goAt >= s.holdAt, 'The Go threshold must not be lower than the Hold threshold.'),
  profile: z.object({
    company: z.string().min(1), portfolios: z.array(z.string().min(1)).min(1), services: z.array(z.string()), certifications: z.array(z.string()),
    insurance: z.array(z.string()), personnel: z.array(z.string()), projects: z.array(z.string()), regions: z.array(z.string()), notes: z.string(),
  }),
  folders: z.object({
    site: z.string(), library: z.string(), nameTemplate: z.string().min(1).refine((s) => s.includes('{code}'), 'The folder name must include {code} so that it is unique.'),
    goNoGo: z.string().min(1), active: z.string().min(1), won: z.string().min(1), lost: z.string().min(1), declined: z.string().min(1), withdrawn: z.string().min(1),
    reviewSubfolders: z.array(z.string()), activeSubfolders: z.array(z.string()),
  }),
  reminders: z.object({ enabled: z.boolean(), firstHours: z.number().min(1).max(720), secondHours: z.number().min(1).max(1440), closingDays: z.number().min(0).max(30) }).refine((r) => r.secondHours > r.firstHours, 'The second reminder must come after the first.'),
  alerts: z.object({ enabled: z.boolean(), dailyBackup: z.boolean() }),
  bidding: z.object({ hourlyRate: z.number().min(0).max(10_000), currency: z.string().trim().regex(/^[A-Z]{3}$/, 'Write the currency with three letters, for example AUD.') }),
  budget: z.object({ monthlyLimit: z.number().min(0).max(1_000_000), inputPrice: z.number().min(0).max(1000), outputPrice: z.number().min(0).max(1000) }), // in US dollars, prices for a million tokens
  general: z.object({
    defaultTimezone: z.string().refine((t) => { try { new Intl.DateTimeFormat('en', { timeZone: t }); return true; } catch { return false; } }, 'Unknown timezone.'),
    simulateOutage: z.boolean(),
  }),
};
export type SettingKey = keyof typeof SCHEMAS;
/** The agents that can learn. Their lessons are kept apart from SCHEMAS, so the Settings page cannot change them: only an approved improvement can. */
export const LEARNERS = ['watcher', 'analyst', 'assistant'] as const;
export type Learner = (typeof LEARNERS)[number];
export type Settings = { [K in SettingKey]: z.infer<(typeof SCHEMAS)[K]> } & { lessons: Record<Learner, { version: number; rules: string[] }> };
const NONE = { version: 0, rules: [] };

export const DEFAULTS: Settings = {
  reminders: { enabled: true, firstHours: 24, secondHours: 48, closingDays: 3 },
  alerts: { enabled: true, dailyBackup: false },
  bidding: { hourlyRate: 0, currency: 'AUD' },
  agents: { watcher: { enabled: true, model: '' }, analyst: { enabled: true, model: '' }, assistant: { enabled: true, model: '' }, improver: { enabled: true, model: '' } },
  budget: { monthlyLimit: 0, inputPrice: 1.5, outputPrice: 9 },
  lessons: { watcher: NONE, analyst: NONE, assistant: NONE },
  permissions: {
    'tender.create': ['administrator', 'portfolio_leader', 'tender_coordinator'],
    'tender.edit': ['tender_coordinator'],
    'pursuit.decide': ['portfolio_leader'],
    'formal.decide': ['executive'],
    'proposal.edit': ['tender_coordinator', 'project_manager', 'reviewer'],
    'submission.record': ['tender_coordinator'],
    'outcome.record': ['tender_coordinator', 'portfolio_leader'],
    'tender.confidential': ['administrator', 'tender_coordinator', 'portfolio_leader', 'executive'],
    'register.sync': ['tender_coordinator'],
    'settings.manage': ['administrator'],
  },
  scoring: {
    weights: { services: 15, experience: 12, personnel: 10, eligibility: 15, resources: 8, effort: 5, commercial: 10, complexity: 5, contract_risk: 8, gaps: 5, time: 7 },
    goAt: 70, holdAt: 50, comfortableDays: 21,
  },
  profile: { // Invented company. Replace it in Settings.
    company: 'Northbank Advisory (sample company)',
    portfolios: ['Infrastructure', 'Water', 'Environment', 'Strategy'],
    services: ['asset management planning', 'water master planning', 'stormwater and flood studies', 'business case development', 'community engagement', 'environmental impact assessment', 'project management', 'infrastructure strategy'],
    certifications: ['ISO 9001 quality management', 'ISO 14001 environmental management'],
    insurance: ['Public liability insurance $20 million', 'Professional indemnity insurance $10 million', 'Workers compensation insurance'],
    personnel: ['3 chartered civil engineers', '2 water engineers', '1 registered environmental practitioner', '4 project managers', '2 economists'],
    projects: ['Riverbend Shire water master plan, 2024', 'Coastal Council stormwater asset management plan, 2025', 'Regional transport business case, 2023'],
    regions: ['Queensland', 'New South Wales'],
    notes: 'We do not carry out construction work and do not hold a builder licence.',
  },
  folders: {
    site: 'Simulated site', library: 'Proposals', nameTemplate: '{code} - {client} - {title}',
    goNoGo: 'Go-No-Go', active: 'Active Proposals', won: 'Archive/Won', lost: 'Archive/Lost', declined: 'Archive/Declined', withdrawn: 'Archive/Withdrawn',
    reviewSubfolders: ['Original Documents', 'Addenda', 'Assessment', 'Approvals'],
    activeSubfolders: ['Original Documents', 'Addenda', 'Assessment', 'Approvals', 'Working Documents', 'Compliance', 'Submission'],
  },
  general: { defaultTimezone: 'Australia/Brisbane', simulateOutage: false },
};

export async function getSettings(db?: Db): Promise<Settings> {
  const rows = await q('select key, value from settings', [], db);
  const s = { ...DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) } as Settings;
  return { ...s, agents: { ...DEFAULTS.agents, ...s.agents } }; // an agent that was added later has no saved choice yet
}
