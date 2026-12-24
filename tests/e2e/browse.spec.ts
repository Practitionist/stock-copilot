import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/*
 * Needs the seeded companies with figures (NSE:INFY, NSE:HDFCBANK and NASDAQ:AAPL among them) and the test
 * catalogue of plans. No sign-in.
 */

// The axe package resolves its own copy of Playwright's types.
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];
const accessible = async (page: Page) => expect((await new AxeBuilder({ page: page as unknown as AxePage }).analyze()).violations).toEqual([]);
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

test('companies with figures come first, with sector, trends and where the figures come from', async ({ page }) => {
  await page.goto('/companies');
  await expect(page.getByText(/We hold figures for \d+ companies so far/)).toBeVisible();
  const tech = page.getByRole('region', { name: /^Technology/ });
  const infosys = tech.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'Infosys Limited' }) });
  await expect(infosys).toContainText('accounts in US dollars');
  await expect(infosys.getByRole('img', { name: /Infosys Limited revenue: from \$/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'How much of each sale is kept as profit?' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /listed companies, without figures yet/ })).toBeVisible();
  await noSidewaysScroll(page);
  await accessible(page);
});

test('the quick filters narrow the list and can be undone by keyboard', async ({ page }) => {
  await page.goto('/companies');
  const filters = page.getByRole('navigation', { name: 'Filter companies' });
  await filters.getByRole('link', { name: 'Banks only' }).press('Enter');
  await expect(page).toHaveURL(/kind=banks/);
  await expect(page.getByRole('link', { name: 'HDFC Bank Limited' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Infosys Limited' })).toHaveCount(0);
  await filters.getByRole('link', { name: 'India' }).click();
  await expect(page).toHaveURL(/market=IN&kind=banks/);
  await expect(page.getByRole('link', { name: /JPMorgan/ })).toHaveCount(0);
  await filters.getByRole('link', { name: 'Banks only (remove)' }).click();
  await expect(page.getByRole('link', { name: 'Infosys Limited' })).toBeVisible();
});

test('a company row opens its page from anywhere on the row', async ({ page }) => {
  await page.goto('/companies');
  const link = page.getByRole('link', { name: 'Apple Inc.' });
  const row = page.getByRole('listitem').filter({ has: link });
  await row.getByText(/^Year to/).click({ force: true });
  await expect(page).toHaveURL(/\/companies\/NASDAQ\/AAPL$/);
});

test('the full list stays reachable and paginated', async ({ page }) => {
  await page.goto('/companies');
  await page.getByRole('link', { name: 'Browse the full list' }).click();
  await expect(page).toHaveURL(/data=all/);
  await expect(page.getByRole('navigation', { name: 'Pages of companies' })).toContainText(/Page 1 of \d+/);
  await noSidewaysScroll(page);
  await accessible(page);
});

test('plans are compared side by side and say the prices are for testing', async ({ page }) => {
  await page.goto('/pricing');
  await expect(page.getByRole('note')).toContainText('These are test prices');
  const free = page.getByRole('region', { name: 'Free' });
  await expect(free).toContainText('15');
  await expect(free).toContainText('About 1 every 2 days');
  await expect(free.getByRole('link', { name: 'Start free' })).toBeVisible();
  await noSidewaysScroll(page);
  await accessible(page);
});

test('methodology works formulas through with real figures and keeps every one reachable', async ({ page }) => {
  await page.goto('/methodology');
  const margin = page.locator('#example-net_margin');
  await expect(margin.getByRole('link').first()).toHaveAttribute('href', /^\/companies\//);
  await expect(margin).toContainText(/÷/);
  await expect(margin).toContainText(/\d+\.\d%/);
  await margin.getByText('What it cannot tell you').press('Enter');
  await expect(margin.getByText(/one-off gain/i)).toBeVisible();
  const lender = page.locator('#example-gross_npa');
  await expect(lender).toContainText('Bad loans');
  await page.locator('summary', { hasText: 'Accounting and distress checks' }).click();
  await expect(page.getByText(/Altman Z″: 6\.56/)).toBeVisible();
  await noSidewaysScroll(page);
  await accessible(page);
});
