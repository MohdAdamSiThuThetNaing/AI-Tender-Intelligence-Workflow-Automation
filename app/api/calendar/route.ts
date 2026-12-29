import { api, file } from '@/lib/api';
import { calendar } from '@/lib/calendar';
import { badRequest } from '@/lib/errors';
/** A calendar file (.ics) with the dates of one tender (?tender=id) or of all open tenders. */
export const GET = api(null, async ({ user, url }) => {
  const id = url.searchParams.get('tender') ?? undefined, c = await calendar(user, id);
  if (!c.count) throw badRequest('There is no date ahead to put in a calendar.');
  return file(c.text, id ? 'Tender dates.ics' : 'All tender dates.ics', 'text/calendar; charset=utf-8');
});
