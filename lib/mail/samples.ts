// Invented emails for the simulated mailbox.
import { asSystem, q } from '../db';
import { buildDates, eml, tenderText } from '../samples';

type Kind = 'tender' | 'digest' | 'addendum' | 'other';
const T = [
  { title: 'Silver Lakes Water Supply Strategy', ref: 'SLC-2027-031', client: 'Silver Lakes Council', location: 'Silver Lakes, Queensland', type: 'Water planning consultancy', scope: 'Prepare a 30 year water supply strategy, including demand forecasts, source options and community engagement.', deliverables: ['Demand forecast', 'Options report', 'Final strategy'], must: ['Tenderers must hold ISO 9001 quality management certification.', 'Tenderers must hold public liability insurance of at least $20 million.'], evaluation: ['Methodology 40%', 'Relevant experience 35%', 'Price 25%'] },
  { title: 'Northgate Bridge Replacement Works', ref: 'NGC-7710', client: 'Northgate City Council', location: 'Northgate, New South Wales', type: 'Construction', scope: 'Demolish the old road bridge and build a new two lane bridge.', deliverables: ['Completed bridge'], must: ['Tenderers must hold a current builder licence for construction work.'], evaluation: ['Price 70%', 'Program 30%'] },
  { title: 'Kestrel Valley Flood Risk Study', ref: 'KVC-FR-12', client: 'Kestrel Valley Council', location: 'Kestrel Valley, New South Wales', type: 'Flood study', scope: 'Model flood behaviour in the valley and recommend measures that reduce the risk to homes.', deliverables: ['Flood model', 'Risk maps', 'Recommendations report'], must: ['Tenderers must hold professional indemnity insurance of at least $10 million.'], evaluation: ['Technical approach 50%', 'Team 30%', 'Price 20%'] },
  { title: 'Eastport Ferry Terminal Business Case', ref: 'EPT-BC-09', client: 'Eastport Transport Authority', location: 'Eastport, Queensland', type: 'Business case', scope: 'Develop a business case for a new ferry terminal, including economic analysis and options assessment.', deliverables: ['Options assessment', 'Economic analysis', 'Final business case'], must: ['Tenderers must provide two referees for similar business cases.'], evaluation: ['Economic method 45%', 'Experience 35%', 'Price 20%'] },
];
export const KINDS: Kind[] = ['tender', 'digest', 'addendum', 'other'];

export const testMail = (kind: Kind) => asSystem(() => make(kind));
async function make(kind: Kind) {
  const d = buildDates(), used = (await q('select reference from tenders where reference is not null')).map((r) => r.reference);
  const next = T.find((t) => !used.includes(t.ref));
  if (kind === 'addendum') {
    const t = (await q(`select title, reference, client from tenders where reference = any($1) and stage not in ('won','lost','withdrawn','declined') order by created_at desc limit 1`, [T.map((x) => x.ref)]))[0];
    if (!t) return null;
    return eml(`Addendum 1 - ${t.reference}`, ['Addendum 1', `Tender title: ${t.title}`, `Reference number: ${t.reference}`, `Client: ${t.client}`, `New closing date: ${d.extended} at 2:00 pm AEST`, '', 'Mandatory requirements', '- Tenderers must attach a signed copy of Addendum 1.'], `${t.client} <procurement@council.example>`);
  }
  if (kind === 'other') return eml('Team lunch on Friday', ['Hello everyone,', 'Lunch is at noon on Friday in the main kitchen. Please tell Sam about any food you do not eat.'], 'Sam Office <office@example.test>');
  if (kind === 'digest') {
    const n = String(Date.now()).slice(-5);
    const small = (title: string, ref: string, client: string, close: string, loc: string) => [`Title: ${title}`, `Reference: ${ref}`, `Client: ${client}`, `Closing date: ${close} at 4:00 pm AEST`, `Location: ${loc}`, ''];
    return eml('Tender alerts for this week', ['Two new opportunities match your search.', '', ...small('Parkside Asset Management Plan', `PSC-${n}`, 'Parkside Council', d.close, 'Queensland'), ...small('Rural Roads Funding Strategy', `RRF-${n}`, 'Western Plains Shire', d.later, 'New South Wales')], 'Tender Portal <alerts@tenderportal.example>');
  }
  const t = next ?? T[0]; // when all are used, the first one shows how a duplicate is recognised
  return eml(`Request for tender: ${t.title}`, ['Dear supplier,', '', 'You are invited to submit a tender. The details are below.', '', ...tenderText({ ...t, close: d.close, today: d.today, submit: 'Upload one PDF to the e-tendering portal before the closing time.' })], `${t.client} <procurement@council.example>`);
}
