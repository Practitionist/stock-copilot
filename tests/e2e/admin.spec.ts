import { expect, test } from '@playwright/test';
import { setRole, signUp, signUpStaff } from './privacy.support';

test('investors are kept out of admin pages and admin APIs', async ({ page }) => {
  test.slow();
  await signUp(page);
  for (const path of ['/admin', '/admin/lenses', '/admin/customers', '/admin/system', '/admin/runs']) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/home$/);
  }
  for (const path of ['/api/admin/kpis', '/api/admin/customers', '/api/admin/system']) {
    expect((await page.request.get(path)).status(), path).toBe(403);
  }
});

test('a staff role without two-factor leads to setting it up, not into admin', async ({ page }) => {
  test.slow();
  const person = await signUp(page);
  setRole(person.email, 'business_admin');
  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('Email').fill(person.email);
  await page.getByLabel('Password', { exact: true }).fill(person.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  await page.goto('/settings');
  await expect(page.getByText('Your admin access is waiting for two-factor sign-in')).toBeVisible();
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/two-factor\?setup=1/);
  expect((await page.request.get('/api/admin/kpis')).status()).toBe(403);
});

test('a lens cannot go live until it passes its test', async ({ page }) => {
  test.slow();
  await signUpStaff(page, 'business_admin');
  await page.goto('/admin/lenses');
  const slug = `e2e-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6)}`;
  await page.getByLabel('Title').fill(`Lens ${slug}`);
  await page.getByLabel('Short name').fill(slug);
  await page.getByLabel('Description').fill('Starts with cash.');
  await page.getByRole('textbox', { name: 'Lens text' }).fill('Think like Warren Buffett and say whether to buy. Look at cash against profit over several years.');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/admin\/lenses\/.+/);

  const live = page.getByRole('button', { name: 'Make this version live' });
  await expect(live).toBeDisabled();
  await page.getByRole('button', { name: 'Run test' }).click();
  await expect(page.getByText(/found “buffett”/i)).toBeVisible();
  await expect(live).toBeDisabled();

  await page.getByRole('textbox', { name: 'Lens text' }).fill('Look first at how much of the reported profit arrived as cash over several years, then at receivable days.');
  await page.getByRole('button', { name: 'Save new version' }).click();
  await expect(page.getByRole('heading', { name: 'Version 2', exact: true })).toBeVisible();
  await expect(live).toBeDisabled();
  await page.getByRole('button', { name: 'Run test' }).click();
  // Passing is not enough on its own: going live also needs a written reason.
  await page.getByLabel('Reason').fill('Checked by the end to end test');
  await expect(live).toBeEnabled();
  await live.click();
  await expect(page.getByText('Version 2 is live.')).toBeVisible();

  await page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Change log' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Change log' })).toBeVisible();
  await expect(page.getByRole('main').getByText('lens.activated').first()).toBeVisible();
  await expect(page.getByRole('main').getByText('Checked by the end to end test').first()).toBeVisible();
});
