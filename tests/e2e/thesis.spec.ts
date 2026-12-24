import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { post, signUp } from './privacy.support';

type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];
const accessible = async (page: Page) => expect((await new AxeBuilder({ page: page as unknown as AxePage }).analyze()).violations).toEqual([]);
// Charts fade in. The scan is of the page once it has settled.
test.use({ contextOptions: { reducedMotion: 'reduce' } });
const fitsScreen = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
const number = (metricKey: string, threshold: number, text: string) => ({ kind: 'METRIC', metricKey, threshold, text, operator: 'GTE', periodType: 'ANNUAL' });
/** Needs Apple's yearly figures: npm run db:seed -- --recorded */
const write = async (page: Page, claims: object[], instrumentId = 'NASDAQ:AAPL') => (await post<{ id: string }>(page, '/api/theses', { instrumentId, title: 'Why I own it', summary: '', claims })).id;

test('a reason is drawn against its limit, and another limit can be tried, saved and undone by keyboard', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.goto('/theses');
  await expect(page.getByText('Example with made-up figures')).toBeVisible();
  const id = await write(page, [number('net_margin', 24, 'Net margin stays at or above 24%'), number('roe', 100, 'I want at least 100% on equity'), { kind: 'TEXT', text: 'People keep their phones for years' }]);

  await page.goto('/theses');
  await expect(page.getByText(/^20\d\d to 20\d\d broken, /).first()).toBeAttached();
  await fitsScreen(page);
  await accessible(page);
  await page.getByRole('link', { name: /Why I own it/ }).click();
  await expect(page).toHaveURL(new RegExp(`/theses/${id}`));
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { name: /^Held in \d of the 8 years we can check$/ }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What the filings said' })).toBeVisible();
  await expect(page.getByText(/and no reason has changed since/)).toBeVisible();
  await fitsScreen(page);
  await accessible(page);

  // Trying changes nothing until it is saved.
  const tryIt = page.getByRole('button', { name: 'Try another limit' });
  await tryIt.first().click();
  const handle = page.getByRole('slider', { name: 'Move your limit for net margin' });
  await expect(handle).toBeFocused();
  await page.keyboard.press('End');
  await expect(page.getByText(/^Net margin stays at or above/)).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Would not have held in any of the 8 years/ })).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Keep 24.0%' }).click();
  await expect(tryIt.first()).toBeFocused();
  await expect(page.getByText('Your saved limit has not changed.')).toBeVisible();

  await tryIt.first().click();
  await page.keyboard.press('ArrowDown');
  await page.getByRole('button', { name: /^Save 2\d\.\d% as my limit/ }).click();
  await expect(page.getByText(/^Saved and checked\. Your limit is now 2\d\.\d%\.$/)).toBeVisible();
  await expect(tryIt.first()).toBeFocused();
  await expect(page.getByRole('heading', { level: 3, name: /Net margin stays at or above 23\.\d+%/ })).toBeVisible();
  // The product promises to remember: the old check stays, with the limit it was judged against.
  await expect(page.getByText(/^Limit changed from 24% to 23\.\d+%\. Net margin was/)).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(/past checks are cleared/);
  await page.getByText('Earlier checks (1)').first().click();
  await expect(page.getByText(/^Net margin was .* You expected at least 24%\.$/)).toBeVisible();

  // The person's own sentence names a number, so they choose what happens to it.
  await tryIt.nth(1).click();
  await page.keyboard.press('PageDown');
  await page.getByRole('button', { name: /as my limit$/ }).click();
  await expect(page.getByText(/^Your sentence says 100, but your limit is/)).toBeVisible();
  await page.getByRole('button', { name: 'Save with a sentence that matches' }).click();
  await expect(page.getByRole('heading', { level: 3, name: /ROE stays at or above/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 3, name: /ROE stays at or above/ })).toBeVisible();
});

test('in the editor the number and the line move together, in the currency the company reports in', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.goto('/theses/new?company=NSE:INFY', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Add another measure' }).click();
  await page.getByLabel('Measure').selectOption('revenue');
  await expect(page.getByRole('heading', { name: 'Revenue so far' })).toBeVisible();
  const limit = page.getByLabel('Your limit ($ million)');
  await limit.fill('18000');
  await expect(page.getByRole('heading', { name: /^Would have held in \d of the \d years/ })).toBeVisible();
  const line = page.getByRole('slider', { name: 'Move your limit for revenue' });
  await expect(line).toHaveAttribute('aria-valuenow', '18000000000');
  await line.press('ArrowUp');
  await expect(limit).not.toHaveValue('18000');
  await expect(page.getByText(/^This holds while revenue is \$18\.\d+ billion or more/)).toBeVisible();
  await limit.fill('9000000');
  await expect(page.getByText(/^Your limit is far above every figure here/)).toBeVisible();
  await expect(line).toHaveCount(0);
  await fitsScreen(page);
  await accessible(page);
});
