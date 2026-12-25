/** The closing day as a calendar block. It turns red when an open tender closes within 7 days. */
export function DateBlock({ t, open = true, big }: { t: { closing_at: Date | string | null; timezone?: string | null }; open?: boolean; big?: boolean }) {
  if (!t.closing_at) return <div className={`date none ${big ? 'big' : ''}`}><b aria-hidden="true">?</b><span aria-hidden="true">No date</span><span className="sr">Closing date not stated</span></div>;
  const d = new Date(t.closing_at), part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-AU', { timeZone: t.timezone || 'UTC', ...o }).format(d);
  const soon = open && d.getTime() - Date.now() < 7 * 86_400_000;
  return <div className={`date ${soon ? 'soon' : ''} ${big ? 'big' : ''}`}><span className="sr">Closes {part({ day: 'numeric', month: 'long', year: 'numeric' })}</span><b aria-hidden="true">{part({ day: 'numeric' })}</b><span aria-hidden="true">{part({ month: 'short' })}</span></div>;
}
