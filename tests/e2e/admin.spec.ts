import { expect, test } from '@playwright/test';
import { Client } from 'pg';
import { accessible, setRole, signUp, signUpStaff } from './privacy.support';

test('investors are kept out of admin pages and admin APIs', async ({ page }) => {
  test.slow();
  await signUp(page);
  for (const path of ['/admin', '/admin/lenses', '/admin/test-questions', '/admin/test-results', '/admin/customers', '/admin/system', '/admin/runs']) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/ask$/);
  }
  expect(await page.evaluate(async () => (await fetch('/api/lenses/samples', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"sample":"drug-maker"}' })).status)).toBe(403);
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

test('a guide cannot go live until it passes its check', async ({ page }) => {
  test.slow();
  await signUpStaff(page, 'business_admin');
  await page.goto('/admin/lenses');
  const slug = `e2e-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6)}`;
  await page.getByLabel('Title').fill(`Guide ${slug}`);
  await page.getByLabel('Short name').fill(slug);
  await page.getByLabel('Description').fill('Starts with cash.');
  await page.getByRole('textbox', { name: 'Guide text' }).fill('Think like Warren Buffett and say whether to buy. Look at cash against profit over several years.');
  await page.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/admin\/lenses\/.+/);

  const live = page.getByRole('button', { name: 'Make this version live' });
  await expect(live).toBeDisabled();
  await page.getByRole('button', { name: 'Check this version' }).click();
  await expect(page.getByText(/found “buffett”/i)).toBeVisible();
  await expect(live).toBeDisabled();

  await page.getByRole('textbox', { name: 'Guide text' }).fill('Look first at how much of the reported profit arrived as cash over several years, then at receivable days.');
  await page.getByRole('button', { name: 'Save new version' }).click();
  await expect(page.getByRole('heading', { name: 'Version 2', exact: true })).toBeVisible();
  await expect(live).toBeDisabled();
  await page.getByRole('button', { name: 'Check this version' }).click();
  // Passing is not enough on its own: going live also needs a written reason.
  await page.getByLabel('Reason').fill('Checked by the end to end test');
  await expect(live).toBeEnabled();
  await live.click();
  await expect(page.getByText('Version 2 is live. Customers can choose it.')).toBeVisible();
  await expect(page.getByText('This guide is live, so it cannot be deleted.')).toBeVisible();

  await page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Change log' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Change log' })).toBeVisible();
  await expect(page.getByRole('main').getByText('guide.activated').first()).toBeVisible();
  await expect(page.getByRole('main').getByText('Checked by the end to end test').first()).toBeVisible();
});

test('a guide and a test question can start from a sample', async ({ page }, { project }) => {
  test.slow();
  // Guides stay for good, so each kind of screen has its own sample, removed before it starts.
  const sample = project.name === 'phone' ? { slug: 'sample-drug-maker', company: 'Reddy', title: 'Drug maker', ask: 'How long does Dr Reddy’s stock' } : { slug: 'sample-it-services-exporter', company: 'Infosys', title: 'IT services exporter', ask: 'How much of each sale does Infosys keep' };
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  await db.query('DELETE FROM lenses WHERE slug = $1', [sample.slug]);
  await db.query('DELETE FROM test_questions WHERE question LIKE $1', [`${sample.ask}%`]);
  await db.end();
  await signUpStaff(page, 'business_admin');

  await page.goto('/admin/lenses', { waitUntil: 'networkidle' });
  await page.getByText(new RegExp(`^Read it\\W+${sample.title}$`)).click();
  const listed = page.locator('#samples').getByRole('listitem').filter({ has: page.getByRole('heading', { name: sample.title }) });
  await expect(listed.getByText(/^Start with /)).toBeVisible();
  await accessible(page);
  await listed.getByRole('button', { name: 'Use this sample' }).click();
  await expect(page.getByRole('heading', { level: 1, name: sample.title })).toBeVisible();
  await expect(page.getByText('Customers cannot choose this guide yet.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Guide text' })).toHaveValue(/^Start with /);

  await page.getByRole('link', { name: 'ask a test question with it' }).click();
  await page.getByRole('button', { name: new RegExp(`^Use this sample\\W+${sample.ask}`) }).click();
  const question = page.getByLabel('Question', { exact: true });
  await expect(question).toBeFocused();
  await expect(question).toHaveValue(new RegExp(`^${sample.ask}`));
  await expect(page.getByLabel('A good answer must cover')).toHaveValue(/^A good answer: \D+$/);
  const figures = page.getByText(/^Our own figures for /).locator('..');
  await expect(figures).toContainText(/\d%?\s*(?:days)?\s*year to 31 March \d{4}/);
  await expect(page.getByRole('combobox', { name: /Guide/ }).locator('option:checked')).toHaveText(sample.title);
  await accessible(page);
  // The question is saved about the company in the box, or not at all. Left without a choice, the box puts the name back.
  const company = page.getByRole('combobox', { name: 'Company' });
  const chosen = await company.inputValue();
  await company.fill('HDFC');
  await expect(figures).toHaveCount(0);
  await question.click();
  await expect(company).toHaveValue(chosen);
  await expect(figures).toBeVisible();
  await company.fill('');
  await expect(figures).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save question' }).click();
  await expect(page.getByText('Choose a company from the list.')).toBeVisible();
  // A company we know by name only is no dead end that shows itself after the question was asked.
  await company.fill('State Bank');
  await page.getByRole('option', { name: /State Bank of India/ }).click();
  await expect(page.getByText('We have no figures for State Bank of India yet.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'add its annual report' })).toHaveAttribute('href', '/documents?company=NSE%3ASBIN');
  await company.fill(sample.company);
  await page.getByRole('option', { name: new RegExp(sample.company) }).first().click();
  await expect(figures).toBeVisible();
  await question.fill(`${await question.inputValue()} My own words.`);
  await page.getByRole('button', { name: 'Save question' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /My own words\.$/ })).toBeVisible();
  await expect(page.getByText('Not run yet.')).toBeVisible();
  await expect(figures).toContainText(/\d%?\s*(?:days)?\s*year to 31 March \d{4}/);
  await page.getByRole('button', { name: 'Delete this question' }).click();
  await page.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(page).toHaveURL(/\/admin\/test-questions$/);

  // A second time it is opened, not copied.
  await page.goto('/admin/lenses', { waitUntil: 'networkidle' });
  await expect(listed.getByRole('button')).toHaveCount(0);
  await listed.getByRole('link', { name: /^Open it/ }).click();
  await expect(page.getByRole('button', { name: /^View version/ })).toHaveCount(1);

  // A draft that is not wanted goes for good, after a second question. The sample is then offered again.
  await page.getByRole('button', { name: 'Delete this guide' }).click();
  await expect(page.getByText('this cannot be undone')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Keep it' }).click();
  await page.getByRole('button', { name: 'Delete this guide' }).click();
  await page.getByRole('button', { name: 'Yes, delete it' }).click();
  await expect(page).toHaveURL(/\/admin\/lenses$/);
  await expect(listed.getByRole('button', { name: /^Use this sample/ })).toBeVisible();
});
