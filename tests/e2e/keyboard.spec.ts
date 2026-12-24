import { expect, test } from '@playwright/test';
import { ownAddress, post, signUp } from './privacy.support';

/** After a press that takes its own button away, the keyboard must land somewhere near, never at the top of the page. */
test('the keyboard stays where the work is after watching, removing and saving', async ({ page }) => {
  test.slow();
  await signUp(page);
  for (const path of ['/companies/NASDAQ/AAPL', '/companies/NASDAQ/MSFT']) {
    await page.goto(path, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Watch' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('link', { name: 'Watching' })).toBeFocused();
  }

  await page.goto('/watchlists', { waitUntil: 'networkidle' });
  const removes = page.getByRole('button', { name: /^Remove .* from / });
  await expect(removes).toHaveCount(2);
  await removes.first().focus();
  await page.keyboard.press('Enter');
  await expect(removes).toHaveCount(1);
  await expect(removes).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(removes).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: /^Add a company to/ })).toBeFocused();

  const rename = page.getByRole('button', { name: /^Rename or delete/ });
  await rename.click();
  await page.getByRole('dialog').getByLabel('Name').fill('To read');
  await page.getByRole('dialog').getByRole('button', { name: 'Save name' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'To read', exact: true })).toBeVisible();
  await expect(rename).toBeFocused();

  await page.goto('/settings', { waitUntil: 'networkidle' });
  const save = page.getByRole('button', { name: 'Save name' });
  await save.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Name saved')).toBeVisible();
  await expect(save).toBeFocused();

  await page.goto('/compare?ids=NASDAQ:AAPL,NASDAQ:MSFT', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Remove Apple Inc. from the comparison' }).focus();
  await page.keyboard.press('Enter');
  const last = page.getByRole('button', { name: 'Remove Microsoft Corp from the comparison' });
  await expect(page.getByRole('button', { name: /from the comparison$/ })).toHaveCount(1);
  await expect(last).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('combobox', { name: 'Add a company' })).toBeFocused();
});

test('a deleted screen can be brought back', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.goto('/screener?run=1&f=roe:GTE:15', { waitUntil: 'networkidle' });
  for (const name of ['One', 'Two']) {
    await page.getByLabel('Save this screen as').fill(name);
    await page.getByRole('button', { name: 'Save screen' }).click();
    await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
    await expect(page.getByLabel('Save this screen as')).toBeFocused();
  }
  await page.getByRole('button', { name: 'Delete saved screen Two' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'Two', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete saved screen One' })).toBeFocused();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('link', { name: 'Two', exact: true })).toHaveAttribute('href', /f=roe%3AGTE%3A15/);
});

test('a password change takes the other sessions off the list', async ({ page, browser }) => {
  test.slow();
  const person = await signUp(page);
  const other = await (await browser.newContext({ baseURL: test.info().project.use.baseURL })).newPage();
  await ownAddress(other);
  await other.goto('/login');
  await post(other, '/api/auth/sign-in/email', { email: person.email, password: person.password });
  await page.goto('/settings', { waitUntil: 'networkidle' });
  const others = page.getByRole('button', { name: 'Sign out', exact: true });
  await expect(others).toHaveCount(1);
  await page.getByLabel('Current password').fill(person.password);
  await page.getByLabel('New password').fill(`${person.password}-new`);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Password changed')).toBeVisible();
  await expect(others).toHaveCount(0);
  await expect(page.getByText('This device', { exact: true })).toHaveCount(1);
  await other.context().close();
});
