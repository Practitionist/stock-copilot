/**
 * Ready-made accounts for showing a test site, made by scripts/preview-demo.ts. They work only on a preview, and only while
 * DEMO_PASSWORD is set. The two staff ones skip two-step sign-in, so nobody needs a phone to look around. PREVIEW_URLS is
 * fixed while a preview is built (next.config.ts), so a production site never treats an account this way.
 */
export const DEMO_ACCOUNTS = [
  { email: 'investor@demo.test', name: 'Demo Investor', role: 'investor' },
  { email: 'business@demo.test', name: 'Demo Business Admin', role: 'business_admin' },
  { email: 'engineer@demo.test', name: 'Demo Engineer', role: 'staff_engineer' },
] as const;
export const isDemoAccount = (email: string, vars: { PREVIEW_URLS?: string; DEMO_PASSWORD?: string } = { PREVIEW_URLS: process.env.PREVIEW_URLS, DEMO_PASSWORD: process.env.DEMO_PASSWORD }): boolean =>
  Boolean(vars.PREVIEW_URLS) && Boolean(vars.DEMO_PASSWORD) && DEMO_ACCOUNTS.some((a) => a.email === email.toLowerCase());
