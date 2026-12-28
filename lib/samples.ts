// Invented tenders for the demonstration. Dates are relative to the day the files are made.
import { Document, Packer, Paragraph } from 'docx';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const M = 'January February March April May June July August September October November December'.split(' ');
export function buildDates(now = new Date()) {
  const day = (n: number) => { const d = new Date(now.getTime() + n * 86_400_000); return `${d.getUTCDate()} ${M[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
  return { today: day(0), close: day(27), extended: day(37), soon: day(5), later: day(45) };
}
export const tenderText = (o: { title: string; ref: string; client: string; close: string; today: string; location: string; type: string; scope: string; deliverables: string[]; must: string[]; optional?: string[]; evaluation: string[]; insurance?: string[]; risks?: string[]; submit: string }) => [
  'REQUEST FOR TENDER', '', `Tender title: ${o.title}`, `Reference number: ${o.ref}`, `Client: ${o.client}`, `Issue date: ${o.today}`, `Closing date: ${o.close} at 2:00 pm AEST`, `Location: ${o.location}`, `Project type: ${o.type}`, '',
  `Scope: ${o.scope}`, '', 'Deliverables', ...o.deliverables.map((x) => `- ${x}`), '', 'Mandatory requirements', ...o.must.map((x) => `- ${x}`), '',
  ...(o.optional ? ['Desirable', ...o.optional.map((x) => `- ${x}`), ''] : []), 'Evaluation criteria', ...o.evaluation.map((x) => `- ${x}`), '',
  ...(o.insurance ? ['Insurance', ...o.insurance.map((x) => `- ${x}`), ''] : []), ...(o.risks ? ['Special conditions', ...o.risks.map((x) => `- ${x}`), ''] : []), `Submission instructions: ${o.submit}`,
];

async function pdf(lines: string[]) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica);
  let pg = doc.addPage([595, 842]), y = 790;
  for (const l of lines) {
    if (y < 60 || /^Evaluation criteria/.test(l)) { pg = doc.addPage([595, 842]); y = 790; }
    if (l) pg.drawText(l, { x: 50, y, size: 10, font, maxWidth: 495, lineHeight: 13 });
    y -= Math.max(1, Math.ceil(font.widthOfTextAtSize(l || ' ', 10) / 480)) * 13 + 4;
  }
  return Buffer.from(await doc.save());
}
const docx = (lines: string[]) => Packer.toBuffer(new Document({ sections: [{ children: lines.map((l) => new Paragraph(l)) }] }));
export const eml = (subject: string, body: string[], from = 'tenders@example.test') =>
  Buffer.from([`From: ${from.includes('<') ? from : `Tender Notices <${from}>`}`, 'To: inbox@example.test', `Subject: ${subject}`, `Date: ${new Date().toUTCString()}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', '', ...body].join('\r\n'));

export async function buildSamples(now = new Date()) {
  const d = buildDates(now);
  const water = tenderText({
    title: 'Riverbend Water Master Plan Update', ref: 'RSC-2027-014', client: 'Riverbend Shire Council', close: d.close, today: d.today, location: 'Riverbend, Queensland', type: 'Water planning consultancy',
    scope: 'Prepare a water master plan for the Riverbend water supply network, including demand forecasts, network modelling and a 20 year investment program.',
    deliverables: ['Demand forecast report', 'Network model and options report', 'Final water master plan'],
    must: ['Tenderers must hold ISO 9001 quality management certification.', 'Tenderers must hold public liability insurance of at least $20 million.', 'Tenderers must provide a completed Schedule of Rates.'],
    optional: ['Experience with regional councils in Queensland.'], evaluation: ['Methodology 40%', 'Relevant experience 30%', 'Price 30%'],
    insurance: ['Public liability insurance of at least $20 million', 'Professional indemnity insurance of at least $10 million'], risks: ['Liquidated damages of $1,500 per day apply to late deliverables.'],
    submit: 'Upload one PDF to the council e-tendering portal before the closing time.',
  });
  const depot = tenderText({
    title: 'Harbour Depot Construction', ref: 'HPA-88120', client: 'Harbour Point Authority', close: d.later, today: d.today, location: 'Harbour Point, New South Wales', type: 'Construction',
    scope: 'Build a new maintenance depot, including earthworks, drainage and a workshop building.', deliverables: ['Completed depot building'],
    must: ['Tenderers must hold a current builder licence for construction work.', 'Tenderers must hold public liability insurance of at least $20 million.'], evaluation: ['Price 60%', 'Program 40%'], submit: 'Email the tender to tenders@harbour.example.',
  });
  const storm = tenderText({
    title: 'Coastal Stormwater Asset Management Plan', ref: 'CC-T-551', client: 'Coastal Council', close: d.close, today: d.today, location: 'Coastal, Queensland', type: 'Water asset management',
    scope: 'Prepare a stormwater asset management plan with condition assessment and renewal forecasts.', deliverables: ['Condition assessment report', 'Stormwater asset management plan'],
    must: ['Tenderers must hold ISO 9001 quality management certification.'], evaluation: ['Methodology 50%', 'Price 50%'], submit: 'Upload through the council portal.',
  });
  const small = (title: string, ref: string, client: string, close: string, loc: string) => [`Title: ${title}`, `Reference: ${ref}`, `Client: ${client}`, `Closing date: ${close} at 4:00 pm AEST`, `Location: ${loc}`, ''];
  const zip = new JSZip();
  zip.file('CC-T-551/Request for Tender.docx', await docx(storm));
  zip.file('CC-T-551/Background.txt', 'Background information\nThe stormwater network has 210 km of pipes. The last inspection was in 2019.');

  return {
    '01 Water master plan tender.pdf': await pdf(water),
    '02 Same tender from another portal.docx': await docx(['Downloaded from a tender portal', ...water]),
    '03 Digest with five opportunities.eml': eml('Weekly tender digest', ['This week there are five opportunities.', '',
      ...small('Regional Bridge Business Case', 'TR-401', 'Department of Regional Transport', d.close, 'Queensland'), ...small('Flood Study for Mill Creek', 'MC-22-7', 'Mill Creek Council', d.soon, 'New South Wales'),
      ...small('Community Engagement Panel', 'CEP-9', 'City of Eastgate', d.later, 'Queensland'), ...small('Wetland Environmental Impact Assessment', 'EIA-310', 'Greenlands Trust', d.close, 'Queensland'),
      ...small('Library Strategy Review', 'LIB-5', 'City of Westgate', d.later, 'New South Wales')]),
    '04 Addendum 1 new closing date.eml': eml('Addendum 1 - RSC-2027-014', ['Addendum 1', 'Tender title: Riverbend Water Master Plan Update', 'Reference number: RSC-2027-014', 'Client: Riverbend Shire Council', `New closing date: ${d.extended} at 2:00 pm AEST`, '', 'Mandatory requirements', '- Tenderers must attach a signed copy of Addendum 1.']),
    '05 Depot construction tender.pdf': await pdf(depot),
    '06 Stormwater tender package.zip': await zip.generateAsync({ type: 'nodebuffer' }),
    '07 Office newsletter.eml': eml('Office closed on Monday', ['Hello everyone,', 'The office is closed on Monday. Enjoy the long weekend.']),
    '08 Damaged file.pdf': Buffer.from('%PDF-1.7 this file is damaged'),
    '09 Outcome of stormwater tender.eml': eml('Outcome of tender CC-T-551', ['Tender title: Coastal Stormwater Asset Management Plan', 'Reference number: CC-T-551', 'Client: Coastal Council', '', 'Thank you for your submission. On this occasion you were unsuccessful.']),
  } as Record<string, Buffer>;
}
