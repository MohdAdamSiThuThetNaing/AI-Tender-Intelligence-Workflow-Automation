import localFont from 'next/font/local';
import './globals.css';

const font = localFont({ src: './fonts/schibsted-grotesk-latin-wght-normal.woff2', weight: '400 900', variable: '--font', display: 'swap' });
export const metadata = { title: 'AI Tender Intelligent Workflow Automation', description: 'Tender register and approval workflow' };
export default function Root({ children }: { children: React.ReactNode }) { return <html lang="en" className={font.variable}><body>{children}</body></html>; }
