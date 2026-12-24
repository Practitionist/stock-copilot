import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { signUp } from './privacy.support';

// The axe package resolves its own copy of Playwright's types.
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];
const accessible = async (page: Page) => expect((await new AxeBuilder({ page: page as unknown as AxePage }).analyze()).violations).toEqual([]);

test('someone new sees what to do first and a labelled example, then a map of what they paid', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.goto('/home', { waitUntil: 'networkidle' });
  await expect(page.getByRole('link', { name: 'Write my first thesis' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Example, not yours:/ })).toBeVisible();
  await accessible(page);

  await page.goto('/portfolio', { waitUntil: 'networkidle' });
  await page.getByLabel('Or paste the rows here').fill('symbol,quantity,average price\nAAPL,10,100\nMSFT,1,400');
  await page.getByRole('button', { name: 'Check the file' }).click();
  await page.getByRole('button', { name: 'Import 2 lines' }).click();
  await expect(page.getByText('Cost, not value.')).toBeVisible();
  await expect(page.getByText(/Largest holding: Apple Inc\., 71\.4% of what you paid/)).toBeVisible();
  await expect(page.getByRole('table', { name: 'Holdings' }).getByRole('link', { name: 'Write why you own it' })).toHaveCount(2);
  // With no price for anything, the price columns are left out and the reason is said once.
  await expect(page.getByRole('columnheader', { name: 'Last close' })).toHaveCount(0);
  await expect(page.getByText(/We have no licensed price for any of these companies/)).toBeVisible();
  await expect(page.getByText('Value at the last close')).toHaveCount(0);
  await page.getByRole('button', { name: 'Table', exact: true }).first().or(page.getByRole('tab', { name: 'Table' }).first()).click();
  await expect(page.getByRole('table', { name: 'Your holdings by what you paid' })).toContainText('No thesis yet');
  await accessible(page);

  await page.goto('/home', { waitUntil: 'networkidle' });
  await expect(page.getByRole('img', { name: /Apple Inc\., revenue by year/ })).toBeVisible();
});
