import localFont from 'next/font/local';
import { cookies } from 'next/headers';
import './globals.css';

const font = localFont({ src: './fonts/schibsted-grotesk-latin-wght-normal.woff2', weight: '400 900', variable: '--font', display: 'swap' });
export const metadata = { title: 'Tender Buddy 2027', description: 'Tender register and approval workflow' };
export default async function Root({ children }: { children: React.ReactNode }) { const c = await cookies(); return <html lang="en" data-theme={c.get('theme')?.value === 'light' ? 'light' : 'dark'} data-rail={c.get('rail')?.value === 'on' ? 'on' : 'off'} className={font.variable}><body>{children}</body></html>; }
