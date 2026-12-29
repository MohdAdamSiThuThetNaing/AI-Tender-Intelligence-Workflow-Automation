import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { COOKIE, userFromToken } from './auth';
/** For pages. Sends people who are not signed in to the login page. */
export async function requireUser(beforeNewPassword = false) {
  const u = (await userFromToken((await cookies()).get(COOKIE)?.value)) ?? redirect('/login');
  if (u.mustChange && !beforeNewPassword) redirect('/password');
  return u;
}
