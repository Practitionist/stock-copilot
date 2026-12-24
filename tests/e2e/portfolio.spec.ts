import { expect, test, type Page } from '@playwright/test';
import { signUp } from './privacy.support';

const CSV = ['symbol,quantity,average price', 'AAPL,10,150', 'MSFT,5,abc', 'NOSUCHSYMBOLZZ,1,1'].join('\n');

test('a CSV file is previewed with line errors, then imported', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.goto('/portfolio');
  await page.getByLabel('Holdings file (CSV)').setInputFiles({ name: 'holdings.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await page.getByRole('button', { name: 'Check the file' }).click();

  await expect(page.getByText('1 of 3 lines will be imported. Nothing is saved until you confirm.')).toBeVisible();
  await expect(page.getByText('The average price “abc” is not a number.')).toBeVisible();
  await expect(page.getByText('We do not know this symbol.')).toBeVisible();

  await page.getByRole('button', { name: 'Import 1 line' }).click();
  await expect(page).toHaveURL(/\/portfolio\?p=/);
  await expect(page.getByText('0 of 1 holding has a written reason')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Holdings' }).getByRole('link', { name: /Apple/ })).toBeVisible();
});

const paste = async (page: Page, csv: string) => {
  await page.getByLabel('Or paste the rows here').fill(csv);
  await page.getByRole('button', { name: 'Check the file' }).click();
};
const row = (page: Page) => page.getByRole('table', { name: 'Holdings' }).getByRole('row').filter({ hasText: 'Apple' });

test('a second broker’s file is added to the first, the same file again replaces it, and the table follows', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.goto('/portfolio');
  await paste(page, 'symbol,quantity,average price\nAAPL,10,100');
  await page.getByRole('button', { name: 'Import 1 line' }).click();
  await expect(row(page)).toContainText('$100.00');
  await expect(page.getByText('Total invested, at cost')).toBeVisible();
  // The map and its table show the same amount, so it is looked for under the summary's own heading.
  await expect(page.locator('section').filter({ has: page.getByRole('heading', { name: 'Summary' }) }).getByText('$1,000', { exact: true })).toBeVisible();

  await paste(page, 'symbol,quantity,average price\nAAPL,30,200');
  await expect(page.getByRole('radio', { name: /Add together/ })).toBeChecked();
  await expect(page.getByText('You hold 10 at $100.00')).toBeVisible();
  await expect(page.getByText('Becomes 40 at $175.00')).toBeVisible();
  await page.getByRole('button', { name: 'Import 1 line' }).click();
  await expect(row(page)).toContainText('$175.00');

  await paste(page, 'symbol,quantity,average price\nAAPL,40,175');
  await expect(page.getByRole('radio', { name: /Replace/ })).toBeChecked();
  await expect(page.getByText(/looks like the same file again/)).toBeVisible();
});

test('adding a company twice asks what to do, accepts commas and a currency sign, and a removal can be undone', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.goto('/portfolio');
  await paste(page, 'symbol,quantity,average price\nAAPL,1000,100');
  await page.getByRole('button', { name: 'Import 1 line' }).click();
  await page.getByRole('button', { name: 'Add a holding' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Company' }).fill('AAPL');
  await page.getByRole('option', { name: /Apple/ }).click();
  await dialog.getByLabel('Quantity').fill('1,5');
  await dialog.getByLabel(/Average buy price/).fill('$1,300.00');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('The quantity “1,5” is not a number.')).toBeVisible();
  await dialog.getByLabel('Quantity').fill('1,000');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('You already hold Apple')).toBeVisible();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(row(page)).toContainText('$700.00');

  await page.getByRole('button', { name: /Edit or remove Apple/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(row(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(row(page)).toContainText('$700.00');
});

test('files that cannot be read are explained', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.goto('/portfolio', { waitUntil: 'networkidle' });
  const choose = (name: string, buffer: Buffer) => page.getByLabel('Holdings file (CSV)').setInputFiles({ name, mimeType: 'text/csv', buffer });
  await choose('empty.csv', Buffer.alloc(0));
  await expect(page.getByText(/This file is empty/)).toBeVisible();
  await choose('renamed.csv', Buffer.from([0x50, 0x4b, 3, 4, 20, 0, 6, 0, 8, 0]));
  await expect(page.getByText(/This is an Excel file, not a CSV.*“Save as”/)).toBeVisible();
});
