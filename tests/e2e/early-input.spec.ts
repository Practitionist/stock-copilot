/*
 * On a slow connection a page can be read, and typed into, long before its script arrives. What was typed, chosen or
 * ticked by then must count. Each test holds the scripts back, acts, then lets them run.
 */
import { expect, test, type Page } from '@playwright/test';
import { newPerson, ownAddress, post, signUp } from './privacy.support';

const CSV = 'symbol,quantity,average price\nAAPL,10,100';

async function beforeScripts(page: Page, path: string, act: () => Promise<unknown>) {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  const hold = '**/_next/static/**/*.js*';
  await page.route(hold, async (route) => { await held; await route.continue(); });
  await page.goto(path, { waitUntil: 'commit' });
  await act();
  release();
  await page.waitForLoadState('networkidle');
  await page.unroute(hold);
}

test('rows pasted before the page is ready can be checked', async ({ page }) => {
  test.slow();
  await signUp(page);
  await beforeScripts(page, '/portfolio', () => page.getByLabel('Or paste the rows here').fill(CSV));
  await page.getByRole('button', { name: 'Check the file' }).click();
  await expect(page.getByText('1 of 1 line will be imported.')).toBeVisible();
});

test('a file chosen and a name typed before the page is ready are the ones used', async ({ page }) => {
  test.slow();
  await signUp(page);
  await beforeScripts(page, '/portfolio', async () => {
    await page.getByLabel('Portfolio name').fill('Early birds');
    await page.getByLabel('Holdings file (CSV)').setInputFiles({ name: 'holdings.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  });
  await expect(page.getByLabel('Or paste the rows here')).toHaveValue(CSV);
  await page.getByRole('button', { name: 'Check the file' }).click();
  await page.getByRole('button', { name: 'Import 1 line' }).click();
  await expect(page).toHaveURL(/\/portfolio\?p=/);
  await expect(page.getByText('Early birds', { exact: true })).toBeVisible();
});

test('a watchlist name and a company typed before the page is ready are not lost', async ({ page }) => {
  test.slow();
  await signUp(page);
  await beforeScripts(page, '/watchlists', () => page.getByLabel('New watchlist').fill('Early list'));
  await page.getByRole('button', { name: 'Create list' }).click();
  await expect(page.getByRole('heading', { name: 'Early list' })).toBeVisible();

  await beforeScripts(page, '/watchlists', () => page.getByRole('combobox', { name: 'Add a company to Early list' }).pressSequentially('AAPL'));
  await page.getByRole('option', { name: /Apple/ }).click();
  await expect(page.getByRole('link', { name: /Apple/ })).toBeVisible();
});

test('a question typed before the page is ready stays, and Enter pressed early still sends it', async ({ page }) => {
  test.slow();
  await signUp(page);
  const box = page.getByRole('textbox', { name: 'Your question' });
  await beforeScripts(page, '/ask?company=NASDAQ:AAPL', () => box.fill('How much debt is there?'));
  await expect(box).toHaveValue('How much debt is there?');
  await expect(page.getByRole('button', { name: 'Ask', exact: true })).toBeEnabled();
  await expect(page).toHaveURL(/\/ask\?company=/);

  await beforeScripts(page, '/ask?company=NASDAQ:AAPL', async () => { await box.fill('How much debt is there?'); await box.press('Enter'); });
  await expect(page).toHaveURL(/\/ask\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'How much debt is there?', level: 2 })).toBeVisible();
  // Afterwards Enter and Shift with Enter work as always.
  await expect(page.getByRole('button', { name: 'Copy with sources' })).toBeVisible({ timeout: 30_000 });
  await box.fill('one');
  await box.press('Shift+Enter');
  await expect(box).toHaveValue('one\n');
});

test('a screen described and a reason written before the page is ready are kept', async ({ page }) => {
  test.slow();
  await signUp(page);
  const words = page.getByLabel('Describe what you are looking for');
  await beforeScripts(page, '/screener', () => words.fill('net margin above 10%'));
  await expect(words).toHaveValue('net margin above 10%');
  await expect(page.getByRole('button', { name: 'Turn into filters' })).toBeEnabled();
  await beforeScripts(page, '/screener', async () => { await words.fill('net margin above 10%'); await words.press('Enter'); });
  await expect(page.getByText('Understood. Change any of it below.')).toBeVisible();

  const why = page.getByLabel(/^Why do you own/);
  await beforeScripts(page, '/theses/new?company=NASDAQ:AAPL', () => why.fill('It keeps most of what it earns. It has little debt.'));
  await expect(why).toHaveValue('It keeps most of what it earns. It has little debt.');
  await expect(page.getByRole('button', { name: /reasons/ }).first()).toBeEnabled();
});

test('typing on the privacy page before it is ready counts', async ({ page }) => {
  test.slow();
  const person = await signUp(page);
  await beforeScripts(page, '/settings/privacy', async () => {
    await page.getByLabel('Nominee’s name').fill('Asha Rao');
    await page.getByLabel('How to reach them').fill('asha@example.com');
    await page.getByLabel('Type DELETE MY ACCOUNT to confirm').fill('DELETE MY ACCOUNT');
    await page.getByLabel('Your password').last().fill(person.password);
  });
  await expect(page.getByRole('button', { name: 'Delete my account' })).toBeEnabled();
  await page.getByRole('button', { name: 'Save nominee' }).click();
  await expect(page.getByText('Nominee saved')).toBeVisible();
});

test('an appearance chosen before the page is ready is saved', async ({ page }) => {
  test.slow();
  await signUp(page);
  await beforeScripts(page, '/settings', () => page.getByLabel('Appearance').selectOption('dark'));
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
});

test('signing up and in works with what was typed before the page was ready', async ({ page, context }) => {
  test.slow();
  const person = newPerson('early');
  await ownAddress(page);
  await beforeScripts(page, '/signup', async () => {
    await page.getByLabel('Your name').fill(person.name);
    await page.getByLabel('Email').fill(person.email);
    await page.getByLabel('Password').fill(person.password);
    await page.getByRole('checkbox', { name: /I accept/ }).check();
  });
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/welcome/);
  await context.clearCookies();
  await ownAddress(page);
  await beforeScripts(page, '/login', async () => {
    await page.getByLabel('Email').fill(person.email);
    await page.getByLabel('Password').fill(person.password);
  });
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/welcome/);
});

test('choices ticked while setting up, before the page is ready, are kept', async ({ page }) => {
  test.slow();
  const person = newPerson('setup');
  await ownAddress(page);
  await page.goto('/signup');
  await post(page, '/api/auth/sign-up/email', { name: person.name, email: person.email, password: person.password });
  await beforeScripts(page, '/welcome', async () => {
    await page.getByRole('checkbox', { name: /I understand/ }).check();
    await page.getByRole('checkbox', { name: /Use AI/ }).check();
  });
  await expect(page.getByRole('checkbox', { name: /Use AI/ })).toBeChecked();
  await page.getByRole('button', { name: 'Continue' }).click();
  // Leaving before the agreement is saved starts again at the first step, as it should.
  await expect(page.getByRole('heading', { name: 'Make it fit you' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await beforeScripts(page, '/welcome?step=2', () => page.getByRole('radio', { name: /^United States/ }).check());
  await expect(page.getByRole('radio', { name: /^United States/ })).toBeChecked();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('combobox', { name: 'Company name or symbol' })).toHaveAttribute('placeholder', 'For example, Apple');
  await page.goto('/settings/privacy');
  await expect(page.getByRole('switch', { name: 'AI answers' })).toBeChecked();
});
