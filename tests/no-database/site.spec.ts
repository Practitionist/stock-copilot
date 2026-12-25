import { spawnSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { PAGES_WITHOUT_DATA } from '../../src/lib/public-pages';
import { accessible } from '../e2e/privacy.support';

const TITLE = 'This test site isn’t connected to its database yet';

for (const path of PAGES_WITHOUT_DATA) test(`${path} works and says that there is no database`, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  expect((await page.goto(path))?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('note').filter({ hasText: TITLE })).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByText('could not load')).toHaveCount(0);
  await expect(page.locator('main form')).toHaveCount(0);
  await accessible(page);
  expect(errors).toEqual([]);
});

for (const path of ['/companies', '/companies/NASDAQ/AAPL', '/corrections', '/screener', '/ask', '/home', '/s/any-token', '/boards/any/print', '/login', '/signup', '/reset-password?token=x', '/admin', '/start', '/not-connected']) test(`${path} says why it is closed`, async ({ page }) => {
  const response = await page.goto(path);
  expect(response?.status()).toBe(503);
  expect(response?.request().redirectedFrom()).toBeNull();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(TITLE);
  await expect(page.locator('main form')).toHaveCount(0);
  expect(await page.content()).not.toMatch(/Prisma|Invalid environment|at \w+ \(/);
});

test('following a link ends on that page too, and going back works', async ({ page }) => {
  await page.goto('/pricing');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Companies' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(TITLE);
  await expect(page).toHaveURL(/\/companies$/);
  await accessible(page);
  await page.getByRole('link', { name: 'Go to the start page' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Ask about a company\./);
});

test('an old sign-in changes nothing', async ({ context, page }) => {
  await context.addCookies([{ name: 'better-auth.session_token', value: 'old.value', url: test.info().project.use.baseURL! }]);
  expect((await page.goto('/ask'))?.status()).toBe(503);
  expect((await page.goto('/'))?.status()).toBe(200);
  await expect(page.getByRole('link', { name: 'Open app' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
});

test('sending a form saves nothing and says so', async ({ request }) => {
  for (const path of ['/start', '/login', '/companies']) {
    const response = await request.post(path, { form: { question: 'x' }, maxRedirects: 0 });
    expect(response.status(), path).toBe(503);
    expect(await response.text(), path).toBe(`${TITLE}, so nothing was saved.`);
  }
});

test('the API gives the usual error, and health does not call this healthy', async ({ request }) => {
  for (const path of ['/api/search?q=apple', '/api/boards', '/api/auth/get-session', '/api/cron/purgeExpired']) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(503);
    expect((await response.json()).error.code, path).toBe('UNAVAILABLE');
  }
  const health = await request.get('/api/health');
  expect(health.status()).toBe(503);
  expect(await health.json()).toMatchObject({ ok: false, database: 'not_set', preview: true });
});

test('the check of a deployed preview passes, and says what it did not test', ({ baseURL }) => {
  test.skip(test.info().project.name !== 'desktop');
  const { status, stdout, stderr } = spawnSync(process.execPath, ['tests/smoke/preview.mjs', baseURL!], { encoding: 'utf8' });
  expect(status, stderr).toBe(0);
  expect(stdout).toContain('NO DATABASE');
  expect(stdout).toContain('were NOT tested');
  expect(stdout).not.toMatch(/healthy|The deployed site works/);
});
