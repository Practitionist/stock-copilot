import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { post, signUp } from './privacy.support';

test('download everything, then delete the account after seeing what is kept', async ({ page }) => {
  test.slow();
  const person = await signUp(page);
  await page.goto('/settings/privacy');

  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download my data' }).click();
  const file = await readFile(await (await download).path(), 'utf8');
  expect(file).toContain(person.email);
  expect(file).not.toContain(person.password);

  await expect(page.getByRole('heading', { name: 'What we have to keep, and why' })).toBeVisible();
  const remove = page.getByRole('button', { name: 'Delete my account' });
  await expect(remove).toBeDisabled();
  await page.getByLabel('Type DELETE MY ACCOUNT to confirm').fill('delete my account');
  await page.getByLabel('Your password').fill(person.password);
  await expect(remove).toBeDisabled();
  await page.getByLabel('Type DELETE MY ACCOUNT to confirm').fill('DELETE MY ACCOUNT');
  await remove.click();
  await expect(page).toHaveURL(/\/account-deleted$/);
  await expect(page.getByRole('heading', { name: 'Your account is deleted' })).toBeVisible();
  await expect(page.getByText(/Consent history: \d+ records?, until/)).toBeVisible();

  await page.goto('/settings');
  await expect(page).toHaveURL(/\/login/);
  await expect(post(page, '/api/auth/sign-in/email', { email: person.email, password: person.password })).rejects.toThrow();
});
