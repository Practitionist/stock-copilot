import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signUp } from './privacy.support';

// The axe package resolves its own copy of Playwright's types.
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];
const accessible = async (page: Page) => expect((await new AxeBuilder({ page: page as unknown as AxePage }).analyze()).violations).toEqual([]);

test('search says which companies have figures', async ({ page }) => {
  await page.goto('/companies');
  await page.getByRole('searchbox', { name: 'Company name or symbol' }).fill('Tata Consultancy');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page).toHaveURL(/q=Tata/);
  await expect(page.getByRole('link', { name: /Tata Consultancy.*No figures yet/ }).first()).toBeVisible();
  await accessible(page);
});

test('a company without figures is still worth a visit: candles, an upload, and others to explore', async ({ page }) => {
  await page.goto('/companies/NSE/TCS');
  await expect(page.getByText('We do not hold figures for this company yet')).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.getByRole('button', { name: 'Show price chart' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Watch' })).toHaveAttribute('href', /^\/signup/);
  await expect(page.getByRole('link', { name: /Infosys/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Upload its annual report' })).toHaveAttribute('href', /^\/signup\?callbackUrl=%2Fdocuments/);
  await accessible(page);
});

test('an unknown company is a 404', async ({ page }) => {
  expect((await page.goto('/companies/NSE/NOSUCHCOMPANY'))?.status()).toBe(404);
});

test('a covered company shows figures with their source and sends visitors to sign up', async ({ page }) => {
  await page.goto('/companies/NASDAQ/AAPL');
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Pricing' })).toBeVisible();
  const business = page.getByRole('region', { name: 'The business in pictures' });
  await expect(business.getByRole('slider', { name: /^Apple, revenue and net profit by financial year/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Growth, yearly' })).toHaveCount(0);
  const growth = business.getByRole('figure').first();
  await growth.getByRole('button', { name: 'Table' }).click();
  await expect(growth.getByRole('columnheader', { name: 'Net profit' })).toBeVisible();
  await business.getByRole('tab', { name: 'Quarterly' }).click();
  await expect(business.getByRole('slider', { name: /^Apple, revenue and net profit by quarter/ })).toBeVisible();
  await page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'Peers' }).click();
  await expect(page.getByRole('heading', { name: 'Apple beside its peers' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await accessible(page);
  await page.getByRole('link', { name: 'Ask about this company' }).click();
  await expect(page).toHaveURL(/\/signup\?callbackUrl=%2Fask%3Fcompany/);
});

test('the wording of two yearly reports can be compared, with table rows laid out', async ({ page }) => {
  await page.goto('/companies/NASDAQ/AAPL');
  await page.getByRole('link', { name: 'Compare the wording of the two reports' }).click();
  await expect(page.getByRole('heading', { name: 'Wording' })).toBeVisible({ timeout: 20_000 });
  await page.locator('details', { hasText: 'Item 7.' }).locator('summary').click();
  await expect(page.getByText('Reworded').first()).toBeVisible();
  await expect(page.locator('#changed')).not.toContainText(' | ');
  await accessible(page);
});

test('a bank shows lending measures under a tidy name', async ({ page }) => {
  await page.goto('/companies/NYSE/JPM');
  await expect(page.getByRole('heading', { level: 1, name: 'JPMorgan Chase & Co', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^The bank kept \$\d+ of every \$100/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^It lends \$\d+ for every \$100/ })).toBeVisible();
  await expect(page.locator('#overview').getByText('Not available')).toHaveCount(0);
  await expect(page.getByRole('region', { name: /^Last 12 months, to / })).toContainText('Net interest income');
  await expect(page.getByText('Beneish M-Score')).toHaveCount(0);
  await page.goto('/companies?q=JPMORGAN+CHASE');
  await expect(page.getByRole('link', { name: /JPMorgan Chase & Co/ }).first()).toBeVisible();
});

test('members keep their own navigation on company pages', async ({ page }) => {
  await signUp(page);
  await page.goto('/companies/NASDAQ/AAPL');
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Screener' })).toBeVisible();
  await page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'Financials' }).click();
  // The heading must not end up hidden under the two bars at the top.
  const heading = page.getByRole('heading', { name: 'The business in pictures' });
  await expect(heading).toBeInViewport();
  const bar = (await page.getByRole('navigation', { name: 'On this page' }).boundingBox())!;
  await expect.poll(async () => (await heading.boundingBox())!.y).toBeGreaterThanOrEqual(bar.height);
  expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual((await page.getByRole('navigation', { name: 'On this page' }).boundingBox())!.y + bar.height - 1);
  await accessible(page);
});

test('every measure is still there as a table, one step away', async ({ page }) => {
  await page.goto('/companies/NASDAQ/AAPL');
  const statements = page.getByRole('region', { name: 'Statements', exact: true });
  await expect(statements.getByRole('region', { name: 'Apple, profit and loss, yearly' }).getByRole('rowheader', { name: 'Net profit' })).toBeVisible();
  await statements.getByRole('tab', { name: 'Quarterly' }).click();
  await statements.getByRole('tab', { name: 'Balance sheet' }).click();
  await expect(statements.getByRole('region', { name: 'Apple, balance sheet, quarterly' }).getByRole('rowheader', { name: 'Total assets' })).toBeVisible();
  await page.getByText(/^Show all \d+ calculated measures as tables$/).click();
  await expect(page.getByRole('region', { name: 'Growth, yearly' }).getByRole('rowheader', { name: 'Revenue', exact: true })).toBeVisible();
  await expect(page.getByText('Promoter holding')).toHaveCount(0);
  // Yearly measures on a quarterly table are kept apart and named.
  await statements.getByRole('tab', { name: 'Quarterly' }).last().click();
  await expect(page.getByRole('region', { name: 'Cash, last 12 months' }).getByRole('rowheader', { name: 'Cash vs profit' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Cash, quarterly' }).getByRole('rowheader', { name: 'Cash vs profit' })).toHaveCount(0);
});

test('an Indian company explains its US filing, its currency and its missing year', async ({ page }) => {
  await page.goto('/companies/NSE/INFY');
  const about = page.getByRole('complementary', { name: 'Where these figures come from' });
  await expect(about).toContainText('Form 20-F');
  await expect(about).toContainText('IFRS');
  await expect(about).toContainText('US dollars');
  await expect(about).toContainText('The report for the year to Mar 2026 has been filed');
  await expect(page.getByRole('tab', { name: 'Quarterly' })).toHaveCount(0);
  await page.goto('/companies/NSE/HDFCBANK');
  await expect(about).toContainText('merged into HDFC Bank in July 2023');
  await expect(page.getByRole('heading', { name: /^Deposits rose \d+% since \d{4}/ })).toBeVisible();
});

test('no words lie on top of each other in documents and dates on a narrow phone', async ({ page }) => {
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ['/companies/NASDAQ/AAPL', '/companies/NSE/HDFCBANK']) {
      await page.goto(path);
      const readout = page.locator('#documents figure dl').first();
      await expect(readout).toContainText('What happened');
      const clash = await readout.evaluate((dl) => {
        // Where the letters are, which can be outside the box that holds them.
        const inked = [...dl.querySelectorAll('dt, dd')].map((el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); });
        return inked.some((a, i) => a.right > window.innerWidth || inked.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
      });
      expect(clash, `${path} at ${width}`).toBe(false);
    }
  }
});

test('what one member follows is never shown to another reader', async ({ page, browser }) => {
  await signUp(page);
  await page.goto('/companies/NASDAQ/NVDA');
  await page.getByRole('button', { name: 'Watch' }).click();
  await expect(page.getByRole('link', { name: 'Watching' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Watching' })).toBeVisible();
  const visitor = await (await browser.newContext({ baseURL: test.info().project.use.baseURL })).newPage();
  await visitor.goto('/companies/NASDAQ/NVDA');
  await expect(visitor.getByRole('link', { name: 'Watch', exact: true })).toHaveAttribute('href', /^\/signup/);
  await visitor.context().close();
});

for (const path of ['/companies/NSE/HDFCBANK', '/companies/NASDAQ/NVDA', '/companies/NYSE/JPM', '/companies/NSE/TCS']) {
  test(`${path} fits the screen and passes accessibility checks in the dark theme`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('theme', 'dark'));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await accessible(page);
  });
}

test('changes are described, not judged', async ({ page }) => {
  await page.goto('/companies/NASDAQ/AAPL');
  const changed = page.getByRole('region', { name: 'What changed in a year' });
  await expect(changed.getByRole('heading', { name: /^\d+ of \d+ measures rose, \d+ fell/ })).toBeVisible();
  await expect(changed.getByText(/better|worse|improved/i)).toHaveCount(0);
  await expect(page.locator('#changed, #overview').locator('.text-up, .text-down')).toHaveCount(0);
});
