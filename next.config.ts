import type { NextConfig } from 'next';
const config: NextConfig = {
  serverExternalPackages: ['pg', 'mammoth', 'exceljs', 'mailparser', 'unpdf'],
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'same-origin' },
    ] }];
  },
};
export default config;
