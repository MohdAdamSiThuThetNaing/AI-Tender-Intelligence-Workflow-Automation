import { createHash } from 'node:crypto';
import JSZip from 'jszip';

export const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
export type Parsed = { status: 'ok' | 'needs_ocr' | 'password' | 'corrupt' | 'unsupported'; text: string; error?: string };
export type InFile = { filename: string; content: Buffer; mime?: string };

export const LIMITS = { file: 25 * 1024 * 1024, zipFiles: 100, zipTotal: 100 * 1024 * 1024 };
export const ext = (n: string) => n.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
export const MIME: Record<string, string> = {
  pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', eml: 'message/rfc822', zip: 'application/zip', txt: 'text/plain', md: 'text/plain', csv: 'text/csv', json: 'application/json',
};

const bad = (status: Parsed['status'], error: string): Parsed => ({ status, text: '', error });
const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0]);
const page = (n: number, t: string) => `[[page ${n}]]\n${t.trim()}`;

/** Turns a file into text. Pages are marked with [[page n]] so that evidence can point to a page. */
export async function parseFile(f: InFile): Promise<Parsed> {
  const e = ext(f.filename);
  if (!f.content.length) return bad('corrupt', 'The file is empty.');
  try {
    if (e === 'pdf') {
      const { getDocumentProxy, extractText } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(f.content));
      const { text } = await extractText(pdf, { mergePages: false });
      if (text.join('').replace(/\s/g, '').length < 40) return bad('needs_ocr', 'This PDF contains only images, so its text must be read with OCR.');
      return { status: 'ok', text: text.map((t, i) => page(i + 1, t)).join('\n') };
    }
    if (e === 'docx' || e === 'xlsx') {
      // A password-protected Office file is an OLE container instead of a ZIP.
      if (f.content.subarray(0, 4).equals(OLE)) return bad('password', 'This file is password-protected. Upload an unlocked copy.');
      if (e === 'docx') {
        const mammoth = (await import('mammoth')).default;
        return ok((await mammoth.extractRawText({ buffer: f.content })).value);
      }
      const Excel = (await import('exceljs')).default;
      const wb = new Excel.Workbook();
      await wb.xlsx.load(f.content as any);
      const out: string[] = [];
      wb.eachSheet((ws) => { out.push(`Sheet: ${ws.name}`); ws.eachRow((r) => out.push((r.values as any[]).slice(1).map((_, i) => r.getCell(i + 1).text).join(' | '))); });
      return ok(out.join('\n'));
    }
    if (['txt', 'md', 'csv'].includes(e)) return ok(f.content.toString('utf8'));
    return bad('unsupported', `.${e || '?'} files are not supported. Use PDF, DOCX, XLSX, EML, ZIP or TXT.`);
  } catch (err: any) {
    if (/password/i.test(`${err?.name} ${err?.message}`)) return bad('password', 'This file is password-protected. Upload an unlocked copy.');
    return bad('corrupt', 'This file is damaged and could not be opened.');
  }
}
const ok = (t: string): Parsed => (t.trim() ? { status: 'ok', text: t.replace(/\u0000/g, '') } : bad('corrupt', 'No text was found in this file.'));

export async function parseEmail(content: Buffer) {
  const { simpleParser } = await import('mailparser');
  const m = await simpleParser(content);
  const body = (m.text ?? '').trim();
  if (!m.subject && !body && !m.attachments.length) throw new Error('This email file is empty or damaged.');
  return {
    subject: m.subject ?? '', from: m.from?.text ?? '', date: m.date ?? null,
    text: `Subject: ${m.subject ?? ''}\nFrom: ${m.from?.text ?? ''}\nDate: ${m.date?.toISOString() ?? ''}\n\n${body}`.replace(/\u0000/g, ''),
    attachments: m.attachments.filter((a) => a.filename && !a.related).map((a) => ({ filename: a.filename!, content: a.content, mime: a.contentType })),
  };
}

/** Unpacks a ZIP. Size is limited while unpacking, so a "zip bomb" cannot fill the memory. */
export async function unzip(content: Buffer): Promise<InFile[]> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(content); } catch (e: any) {
    throw new Error(/encrypt/i.test(e?.message) ? 'This ZIP is password-protected. Upload an unlocked copy.' : 'This ZIP is damaged and could not be opened.');
  }
  const files = Object.values(zip.files).filter((f) => !f.dir && !/(^|\/)(__MACOSX|\.)/.test(f.name));
  if (files.length > LIMITS.zipFiles) throw new Error(`This ZIP has more than ${LIMITS.zipFiles} files.`);
  const out: InFile[] = [];
  let total = 0;
  for (const f of files) {
    const parts: Buffer[] = [];
    await new Promise<void>((res, rej) => {
      const s = f.nodeStream();
      s.on('data', (d: Buffer) => { total += d.length; if (total > LIMITS.zipTotal) { (s as any).destroy?.(); rej(new Error('This ZIP is too large when unpacked.')); } else parts.push(d); });
      s.on('end', () => res()); s.on('error', rej);
    });
    out.push({ filename: f.name.split('/').pop()!, content: Buffer.concat(parts) });
  }
  return out;
}

export function chunk(text: string, size = 900): { page: number | null; body: string }[] {
  const out: { page: number | null; body: string }[] = [];
  let pg: number | null = null, buf = '';
  const push = () => { if (buf.trim()) out.push({ page: pg, body: buf.trim() }); buf = ''; };
  for (const line of text.split('\n')) {
    const m = line.match(/^\[\[page (\d+)\]\]$/);
    if (m) { push(); pg = Number(m[1]); continue; }
    for (let i = 0; i < Math.max(line.length, 1); i += size) {
      if (buf.length + line.length > size) push();
      buf += line.slice(i, i + size) + '\n';
    }
  }
  push();
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, ' ').trim();
/** Finds a quote in the source text. Returns null when the quote is not really there. */
export function locate(quote: string | null | undefined, text: string): { page: number | null } | null {
  const n = norm(quote ?? '');
  if (n.length < 3) return null;
  let pg: number | null = null;
  const pages = text.split(/\[\[page (\d+)\]\]/);
  if (norm(pages[0]).includes(n)) return { page: null };
  for (let i = 1; i < pages.length; i += 2) { pg = Number(pages[i]); if (norm(pages[i + 1]).includes(n)) return { page: pg }; }
  return norm(text.replace(/\[\[page \d+\]\]/g, ' ')).includes(n) ? { page: null } : null;
}
