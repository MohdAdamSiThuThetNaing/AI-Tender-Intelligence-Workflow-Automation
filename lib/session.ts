import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { COOKIE, userFromToken } from './auth';
/** For pages. Sends people who are not signed in to the login page. */
export async function requireUser() { return (await userFromToken((await cookies()).get(COOKIE)?.value)) ?? redirect('/login'); }
