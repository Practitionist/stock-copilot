import { AxeBuilder } from '@axe-core/playwright';
import { BRAND } from '../../src/lib/brand.ts';
import { expect, test, type Page } from '@playwright/test';

// These need a seeded database: scripts/seed.ts loads HDFC Bank, Infosys, Dr. Reddy's and Apple.
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];
const accessible = async (page: Page) => expect((await new AxeBuilder({ page: page as unknown as AxePage }).analyze()).violations).toEqual([]);
const outside = (page: Page) => { const seen: string[] = []; page.on('request', (r) => { if (!/^(data|blob):/.test(r.url()) && new URL(r.url()).hostname !== 'localhost') seen.push(r.url()); }); return seen; };

test('the first screen is a working demo on real figures, and asks nothing of other sites', async ({ page }) => {
  const seen = outside(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: BRAND.tagline })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^HDFC Bank’s deposits .*\d+%/ })).toBeVisible();
  await expect(page.getByText(/made-up|Example Textiles/i)).toHaveCount(0);
  await page.getByRole('tab', { name: 'Infosys' }).click();
  await expect(page.getByRole('heading', { name: /^Infosys’ sales / })).toBeVisible();
  await page.getByRole('tab', { name: 'Apple' }).click();
  await expect(page.getByRole('heading', { name: /^Apple keeps / })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(seen).toEqual([]);
});

test('a finding opens its evidence, with a link to the filing', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Source 1: Deposits/ }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText(/crore$/)).toBeVisible();
  await expect(sheet.getByRole('link', { name: /Open the source/ })).toHaveAttribute('href', /^https:\/\/www\.sec\.gov\//);
  await accessible(page);
});

test('the reason breaks or holds as its limit moves, by keyboard and by dragging', async ({ page }) => {
  await page.goto('/');
  const limit = page.getByRole('slider', { name: 'Move your limit for low-cost share of deposits' });
  const reason = page.locator('[aria-live="polite"]', { hasText: 'Low-cost share of deposits stays above' });
  await expect(reason).toContainText('Broken');
  await limit.focus();
  await page.keyboard.press('End');
  await expect(reason).toContainText(/Broken in \d of 8/);
  await page.keyboard.press('Home');
  await expect(reason).toContainText('Intact');
  await limit.scrollIntoViewIfNeeded();
  const box = (await limit.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y - 140, { steps: 8 });
  await page.mouse.up();
  await expect(reason).toContainText('Broken');
});

test('the screener glimpse filters real companies', async ({ page }) => {
  await page.goto('/');
  const region = page.getByRole('region', { name: 'Narrow the list by what the accounts say' });
  const rows = region.getByRole('listitem');
  const before = await rows.count();
  await region.getByRole('button', { name: 'ROE over 20%' }).click();
  await expect.poll(() => rows.count()).toBeLessThan(before);
  await expect(region.getByText(/^\d+ of \d+ companies match$/)).toBeVisible();
});

test('candlesticks load only when asked for', async ({ page }) => {
  await page.route(/tradingview\.com/, (route) => route.abort());
  const seen = outside(page);
  await page.goto('/');
  const region = page.getByRole('region', { name: 'Candlesticks, when you want them' });
  await region.getByRole('button', { name: 'Reliance' }).click();
  await expect(region.getByText('Daily candlesticks for Reliance')).toBeVisible();
  expect(seen).toEqual([]);
  await region.getByRole('button', { name: 'Show price chart' }).click();
  await expect(region.getByText('The chart did not load')).toBeVisible();
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.every((u) => new URL(u).hostname.endsWith('tradingview.com'))).toBe(true);
});

test('a chart below the fold is already drawn while it waits to animate', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const waiting = page.locator('[data-reveal="wait"]').first();
  await expect(waiting).toBeAttached();
  const marks = await waiting.locator('.viz-wipe, .viz-fade, .viz-grow').evaluateAll((all) => all.map((e) => { const c = getComputedStyle(e); return [c.clipPath, c.opacity, c.transform].join(); }));
  expect(marks.length).toBeGreaterThan(0);
  expect(new Set(marks)).toEqual(new Set(['none,1,none']));
});

for (const theme of ['light', 'dark']) {
  test(`passes accessibility checks and never scrolls sideways, ${theme}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((t) => localStorage.setItem('theme', t), theme);
    await page.goto('/');
    await expect(page.getByRole('tab', { name: 'HDFC Bank' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await accessible(page);
  });
}

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the charts are already drawn', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Money customers keep with the bank').first()).toBeVisible();
    await expect(page.getByText('27.1', { exact: true }).first()).toBeVisible();
    await expect(page.locator('[data-reveal]')).toHaveCount(0);
  });
});

test('flags are explained on an illustration, and a real company appears only with calm checks', async ({ page }) => {
  await page.goto('/');
  const region = page.getByRole('region', { name: /^Patterns worth a second look/ });
  await expect(region.getByText('An illustration, not a company’s figures')).toBeVisible();
  await expect(region.getByRole('heading', { name: 'The same checks on Dr. Reddy’s: none raised a flag' })).toBeVisible();
  await expect(region.getByText('No flag', { exact: true }).first()).toBeVisible();
  await expect(region.getByText('Flag', { exact: true })).toHaveCount(0);
  await expect(region.getByText(/NVIDIA|Beneish|misstate/i)).toHaveCount(0);
});

test('HDFC Bank’s ROE carries its accounting and merger note', async ({ page }) => {
  await page.goto('/');
  const region = page.getByRole('region', { name: 'Narrow the list by what the accounts say' });
  await expect(region.getByRole('link', { name: /HDFC Bank/ })).toContainText('US GAAP, after a merger');
  await expect(region.getByText(/HDFC Bank’s ROE follows US GAAP accounts/)).toBeVisible();
});

test('the watched reasons say the limits are yours, and none is broken by bad loans', async ({ page }) => {
  await page.goto('/');
  const watch = page.getByRole('region', { name: /years of keeping an eye on it$/ });
  await expect(watch.getByText(/Your limit, for example 40/)).toBeVisible();
  await expect(watch.getByText('Bad loans crossed your limit')).toHaveCount(0);
});

test('the landing page fits the narrowest phones', async ({ page }) => {
  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Start free. Grow into it.' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${width} px`).toBeLessThanOrEqual(0);
  }
});
