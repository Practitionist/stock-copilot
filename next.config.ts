import { readdirSync } from 'node:fs';
import type { NextConfig } from 'next';
import { withWorkflow } from 'workflow/next';
import { previewUrls } from './src/lib/site-url.ts';

const latestMigration = readdirSync('prisma/migrations', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort().at(-1) ?? '';

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

/** Where Vercel puts the visitor's real address. Limits per address read only this. See src/server/lib/client-ip.ts. */
const ipHeader = process.env.VERCEL ? 'x-real-ip' : '';

const nextConfig: NextConfig = {
  env: { IP_HEADER: ipHeader, PREVIEW_URLS: previewUrls(process.env).join(' '), LATEST_MIGRATION: latestMigration, BUILD_COMMIT: process.env.VERCEL_GIT_COMMIT_SHA ?? '' },
  serverExternalPackages: ['pg'],
  // Pages get their policy from src/proxy.ts, which adds a nonce. Nothing an API answers should ever run or be framed.
  async headers() { return [{ source: '/:path*', headers: securityHeaders },
    // A shared board is for whoever was given its address. Search engines keep out and the address is never sent to another site.
    { source: '/s/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }, { key: 'Referrer-Policy', value: 'same-origin' }, { key: 'Cache-Control', value: 'private, no-store' }] },
    { source: '/api/:path*', headers: [{ key: 'Content-Security-Policy', value: "default-src 'none'; frame-ancestors 'none'" }] }]; },
};
export default withWorkflow(nextConfig);
