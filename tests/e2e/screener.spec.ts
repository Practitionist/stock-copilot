import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signUp } from './privacy.support';

type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];
const accessible = async (page: Page) => expect((await new AxeBuilder({ page: page as unknown as AxePage }).analyze()).violations).toEqual([]);
// Charts fade in. The scan is of the page once it has settled.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

/** On a phone the form folds into one line once there are results. */
const openForm = async (page: Page) => { const change = page.getByRole('button', { name: 'Change', exact: true }); if (await change.isVisible()) await change.click(); };

test('plain English becomes editable filters, and the screen can be saved and reopened', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.goto('/screener');
  await page.getByLabel('Describe what you are looking for').fill('US companies with debt to equity below 1 and honest management');
  await page.getByRole('button', { name: 'Turn into filters' }).click();

  await expect(page).toHaveURL(/f=debt_to_equity/);
  await expect(page.getByText('Not understood, so not applied')).toBeVisible();
  await expect(page.getByText('honest management')).toBeVisible();

  const value = page.getByLabel('Debt to equity: value in times');
  await expect(value).toHaveValue('1');
  await value.fill('2');
  await page.getByRole('button', { name: 'Show companies' }).click();
  await expect(page).toHaveURL(/debt_to_equity%3ALT%3A2/);

  await page.getByLabel('Save this screen as').fill('Low debt');
  await page.getByRole('button', { name: 'Save screen' }).click();
  const saved = page.getByRole('link', { name: 'Low debt', exact: true });
  await expect(saved).toBeVisible();

  await page.goto('/screener');
  await saved.click();
  await expect(page.getByLabel('Debt to equity: value in times')).toHaveValue('2');
});

test('an amount keeps its size through every market change, and the explanation belongs to the filters shown', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.goto('/screener', { waitUntil: 'networkidle' });
  const words = page.getByLabel('Describe what you are looking for');
  const amount = page.getByLabel(/^Revenue: value/);
  for (const before of ['ALL', 'US']) {
    await openForm(page);
    await page.getByLabel('Market').selectOption(before);
    await words.fill('revenue above $100bn');
    await page.getByRole('button', { name: 'Turn into filters' }).click();
    await expect(page).toHaveURL(before === 'US' ? /country=US&f=revenue%3AGT%3A100000000000/ : /currency=USD&f=revenue%3AGT%3A100000000000/);
    await expect(amount).toHaveValue('100000');
    await expect(page.getByText('Your amount: $100 billion.')).toBeVisible();
    await page.getByLabel('Market').selectOption('US');
    await page.getByRole('button', { name: 'Show companies' }).click();
    await expect(page.getByRole('region', { name: 'Companies found' })).toBeFocused();
    await expect(page).toHaveURL(/f=revenue%3AGT%3A100000000000/);
  }
  await openForm(page);
  await words.fill('ROE not above 20');
  await page.getByRole('button', { name: 'Turn into filters' }).click();
  await expect(page).toHaveURL(/f=roe%3ALTE%3A20/);
  await expect(page.getByText('Understood. Change any of it below.')).toBeVisible();
  await page.goBack();
  await expect(amount).toHaveValue('100000');
  await expect(page.getByText('Understood. Change any of it below.')).toHaveCount(0);
});

test('a company is matched in the currency of its accounts, and named when that leaves it out', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.goto('/screener?run=1&country=IN&f=revenue:GTE:1000000000', { waitUntil: 'networkidle' });
  const found = page.getByRole('region', { name: 'Companies found' });
  await expect(found.getByRole('link', { name: 'Wipro Limited' })).toBeVisible();
  await expect(found.getByText(/Left out because its accounts are not in rupees: Infosys Limited \(US dollars\)/)).toBeVisible();
  await openForm(page);
  await expect(page.getByText(/Keeps 3 of 4 companies; 1 reports in another currency, so it is left out\./)).toBeVisible();
  await page.getByLabel('Revenue: currency').selectOption('USD');
  await page.getByLabel(/^Revenue: value/).fill('1000');
  await page.getByRole('button', { name: 'Show companies' }).click();
  await expect(page).toHaveURL(/country=IN&currency=USD/);
  await expect(found.getByRole('link', { name: 'Infosys Limited' })).toBeVisible();
  await expect(found.getByRole('link', { name: 'Wipro Limited' })).toHaveCount(0);
  await expect(found).toContainText(/\$19\.\d+ billion/);
});

test('Enter opens the first match, even before the list has arrived', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.goto('/boards', { waitUntil: 'networkidle' });
  await page.route('**/api/search*', async (route) => { await new Promise((r) => setTimeout(r, 600)); await route.continue(); });
  await page.getByRole('combobox', { name: 'Search companies' }).fill('jp morgan');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/companies\/NYSE\/JPM$/, { timeout: 20_000 });
});

test('three views of the same results, with choices that Back and saved screens keep', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.goto('/screener', { waitUntil: 'networkidle' });
  await page.getByRole('link', { name: 'Does it earn well on its owners’ money?' }).click();
  await expect(page).toHaveURL(/f=roe%3AGTE%3A15/);
  await expect(page.getByRole('region', { name: 'Companies found' })).toBeVisible();
  await openForm(page);
  await expect(page.getByText(/Keeps \d+ of \d+ companies/)).toBeVisible();

  // Counting while typing asks the server for nothing.
  await page.waitForLoadState('networkidle');
  const asked: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST') asked.push(r.url()); });
  await page.getByLabel('ROE: value in %').fill('100000');
  await expect(page.getByText(/Keeps 0 of \d+ companies/)).toBeVisible();
  expect(asked).toEqual([]);
  await page.getByLabel('ROE: value in %').fill('5');
  await page.getByRole('button', { name: 'Show companies' }).click();
  await expect(page).toHaveURL(/f=roe%3AGTE%3A5/);
  await expect(page.getByRole('img', { name: /^Apple Inc\., ROE: from / })).toBeVisible();
  await accessible(page);

  const views = page.getByRole('navigation', { name: 'How to show the companies' });
  await views.getByRole('link', { name: 'Heatmap' }).click();
  await expect(page).toHaveURL(/view=heatmap/);
  const heat = page.getByRole('table', { name: /^Companies by sector, shaded/ });
  await expect(heat.getByRole('row', { name: /^JPMorgan/ })).toContainText('Not applicable');
  // Every "middle of" is the number of companies in that sector with that figure.
  const counts = await heat.evaluate((table) => {
    const wrong: string[] = [];
    let seen = 0;
    const rows = [...table.querySelectorAll('tbody tr')];
    rows.forEach((row, i) => {
      if (!row.querySelector('th[scope=colgroup]')) return;
      const next = rows.findIndex((r, j) => j > i && r.querySelector('th[scope=colgroup]'));
      const mine = rows.slice(i + 1, next < 0 ? undefined : next);
      [...row.querySelectorAll('td')].forEach((cell, k) => {
        const said = /middle of (\d+)/.exec(cell.textContent ?? '')?.[1];
        if (!said) return;
        seen += 1;
        const have = mine.filter((r) => !r.querySelectorAll('td')[k]!.className.includes('border-dashed')).length;
        if (Number(said) !== have) wrong.push(`${row.textContent}: ${said} but ${have}`);
      });
    });
    return { wrong, seen };
  });
  expect(counts.wrong).toEqual([]);
  expect(counts.seen).toBeGreaterThan(0);
  await accessible(page);
  await page.getByText(/^Measures shown/).click();
  await page.getByLabel('ROCE').check();
  await page.getByRole('button', { name: 'Show these measures' }).click();
  await expect(heat.getByRole('columnheader', { name: 'ROCE' })).toBeVisible();

  await views.getByRole('link', { name: 'Scatter' }).click();
  await expect(page).toHaveURL(/view=scatter/);
  await page.getByLabel('Upwards').selectOption('net_margin');
  await expect(page).toHaveURL(/y=net_margin/);
  await expect(page.getByRole('heading', { name: 'Net margin against ROE' })).toBeVisible();
  // One company on the chart by keyboard, one from the list.
  await page.getByRole('slider', { name: /^Net margin against ROE/ }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/1 of 5 chosen\.$/)).toBeVisible();
  await page.getByRole('list', { name: 'Companies' }).getByRole('button', { pressed: false }).last().click();
  await accessible(page);
  await page.getByRole('link', { name: 'Compare 2 companies' }).click();
  await expect(page).toHaveURL(/\/compare\?ids=/);
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Compare 2 companies' })).toBeVisible();

  await page.getByLabel('Save this screen as').fill('Margins');
  await page.getByRole('button', { name: 'Save screen' }).click();
  await expect(page.getByRole('link', { name: 'Margins', exact: true })).toBeVisible();
  await page.goto('/screener');
  await page.getByRole('link', { name: 'Margins', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Net margin against ROE' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test('the first companies are in view, and a phone folds the form into one line', async ({ page, isMobile }) => {
  test.slow();
  await signUp(page);
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 });
  const inView = async () => { const bottom = page.viewportSize()!.height; for (const row of [1, isMobile ? 1 : 2]) { const box = (await page.getByRole('region', { name: 'Companies found' }).getByRole('row').nth(row).boundingBox())!; expect(box.y + box.height).toBeLessThanOrEqual(bottom); } };
  for (const url of ['/screener?run=1', '/screener?run=1&f=roe:GTE:15&f=net_margin:GTE:10']) { await page.goto(url, { waitUntil: 'networkidle' }); if (!isMobile || url.includes('f=')) await inView(); }
  if (!isMobile) return;

  await expect(page.getByText('ROE at least 15%, net margin at least 10%.')).toBeVisible();
  const value = page.getByLabel('ROE: value in %');
  await expect(value).toBeHidden();
  const change = page.getByRole('button', { name: 'Change', exact: true });
  await expect(change).toHaveAttribute('aria-expanded', 'false');
  await change.focus();
  await page.keyboard.press('Enter');
  await expect(value).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
  await accessible(page);
  await value.fill('5');
  await page.getByRole('button', { name: 'Show companies' }).click();
  await expect(page.getByRole('region', { name: 'Companies found' })).toBeFocused();
  await expect(page.getByText('ROE at least 5%, net margin at least 10%.')).toBeVisible();
  await expect(value).toBeHidden();
  await page.goBack();
  await expect(page.getByText('ROE at least 15%, net margin at least 10%.')).toBeVisible();
  await expect(value).toBeHidden();
});
