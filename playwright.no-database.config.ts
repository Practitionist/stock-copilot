import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 3100) + 2;
const baseURL = `http://localhost:${port}`;
/** Every name an address can have, blank, which counts as unset. */
const NO_ADDRESS = Object.fromEntries(['DATABASE_URL', 'DATABASE_URL_UNPOOLED', 'DIRECT_URL', 'POSTGRES_URL', 'POSTGRES_PRISMA_URL', 'POSTGRES_URL_NON_POOLING', 'BETTER_AUTH_SECRET'].map((name) => [name, '']));

/**
 * The site as Vercel builds a preview that has no database yet. It leaves its build and what that kept in .next. Building
 * again with a database and running the usual journeys, as CI does next, shows that nothing of it stays.
 */
export default defineConfig({
  testDir: 'tests/no-database',
  reporter: [['list']],
  use: { baseURL },
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'] } }, { name: 'phone', use: { ...devices['Pixel 7'] } }],
  webServer: { command: `node scripts/vercel-build.mjs && npx next start -p ${port}`, url: `${baseURL}/pricing`, timeout: 300_000, env: { ...NO_ADDRESS, VERCEL: '1', VERCEL_ENV: 'preview', VERCEL_URL: `localhost:${port}` } },
});
