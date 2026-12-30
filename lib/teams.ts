export type Line = { title: string; text: string; people: string; path: string; urgent: boolean };
export interface Channel { name: string; simulated: boolean; send(lines: Line[], heading?: string): Promise<void> }

/** An Adaptive Card. TextRun shows text exactly as it is, so a tender title can never become a link or other formatting. */
export function card(lines: Line[], heading?: string) {
  const app = process.env.APP_URL?.replace(/\/$/, '');
  const run = (text: string, o: object = {}) => ({ type: 'RichTextBlock', inlines: [{ type: 'TextRun', text, ...o }], spacing: 'Small' });
  return { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4',
    body: [run(heading ?? (lines.length === 1 ? 'A tender needs you' : `${lines.length} tenders need you`), { size: 'Large', weight: 'Bolder' }),
      ...lines.map((l) => ({ type: 'Container', separator: true, spacing: 'Medium', items: [run(l.title, { weight: 'Bolder' }), run(l.text, l.urgent ? { color: 'Attention' } : {}), run(`For: ${l.people}`, { isSubtle: true })] }))],
    ...(app ? { actions: [{ type: 'Action.OpenUrl', title: 'Open Tender Buddy 2.7', url: lines.length === 1 ? app + lines[0].path : app }] } : {}),
  } }] };
}

/** The only place that chooses where reminders go. The address of a Teams workflow is a secret and is never shown or logged. */
export function teams(): Channel {
  const url = process.env.TEAMS_WEBHOOK_URL?.trim();
  if (!url) return { name: 'Simulated Teams channel', simulated: true, async send() {} };
  return { name: 'Microsoft Teams', simulated: false, async send(lines, heading) {
    let u: URL;
    try { u = new URL(url); } catch { throw new Error('TEAMS_WEBHOOK_URL is not a web address.'); }
    if (u.protocol !== 'https:' && u.hostname !== 'localhost') throw new Error('TEAMS_WEBHOOK_URL must start with https.');
    const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(card(lines, heading)), redirect: 'error', signal: AbortSignal.timeout(20_000) }).catch(() => { throw new Error('Microsoft Teams could not be reached.'); });
    await r.body?.cancel();
    if (!r.ok) throw new Error(`Microsoft Teams did not accept the message (${r.status}).`);
  } };
}
