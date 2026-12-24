import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';
import { accessible, newPerson, ownAddress, post } from './privacy.support';

test.setTimeout(90_000);
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
async function fillSignUp(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Your name').fill('E2E Person');
  await page.getByLabel('Email').fill(`e2e-${crypto.randomUUID()}@example.com`);
  await page.getByLabel('Password').fill('correct-horse-battery');
  await page.getByRole('checkbox', { name: /I accept/ }).check();
  // Sign-ups are limited to a few every ten seconds, and other specs sign people up at the same time.
  await expect(async () => {
    const create = page.getByRole('button', { name: 'Create account' });
    if (await create.isEnabled({ timeout: 500 }).catch(() => false)) await create.click();
    await expect(page).toHaveURL(/\/welcome/, { timeout: 4000 });
  }).toPass({ timeout: 40_000 });
  await page.waitForLoadState('networkidle');
}
async function agree(page: Page) {
  await page.getByRole('checkbox', { name: /I understand/ }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
}

test('a question typed on the front page waits through sign-up and is asked at the end', async ({ page }) => {
  const asked = 'How have HDFC Bank’s bad loans changed?';
  await ownAddress(page);
  const addresses: string[] = [];
  page.on('request', (r) => addresses.push(decodeURIComponent(r.url()), decodeURIComponent(r.headers().referer ?? '')));
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByLabel('Ask your own question').fill(asked);
  await page.getByRole('button', { name: 'Ask', exact: true }).first().click();
  await expect(page).toHaveURL(/\/signup/);
  await expect(page.getByText(asked)).toBeVisible();
  await accessible(page);
  await fillSignUp(page);
  await expect(heading(page, 'Before you start')).toBeVisible();
  await expect(page.getByText(asked)).toBeVisible();
  await agree(page);
  await expect(heading(page, 'Your question is ready')).toBeFocused();
  await expect(page.getByLabel('Your question')).toHaveValue(asked);
  await accessible(page);
  const sent: string[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/copilot')) sent.push(r.postData() ?? ''); });
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page).toHaveURL(/\/ask\/[0-9a-f-]{36}$/);
  await expect(page.getByText('Added a chart of gross bad loans').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 2, name: `You asked: ${asked}` })).toBeVisible();
  expect(sent).toHaveLength(1); // asked once
  // What a visitor types is private: it was in no address, so in no server log, and nothing is left of it.
  expect(addresses.filter((a) => a.includes('bad loans'))).toEqual([]);
  expect((await page.context().cookies()).map((c) => c.name)).not.toContain('waiting-question');
  await page.goto('/ask');
  await expect(page.getByLabel('Your question')).toHaveValue('');
});

test('the question survives signing in through another site, as with Google', async ({ page }) => {
  // The other site sends the browser back with a redirect, as Google does after its own page. 127.0.0.1 is not the site "localhost".
  let back = '';
  const other = createServer((req, res) => { if (req.url === '/agreed') res.writeHead(302, { location: back }).end(); else res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>Sign in</title><a href="/agreed">Continue</a>'); });
  await new Promise<void>((ready) => { other.listen(0, '127.0.0.1', ready); });
  try {
    await ownAddress(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByLabel('Ask your own question').fill('How much debt does Wipro have?');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/signup$/);
    const person = newPerson('google');
    back = new URL('/welcome', page.url()).href;
    await post(page, '/api/auth/sign-up/email', { name: person.name, email: person.email, password: person.password });
    await page.goto(`http://127.0.0.1:${(other.address() as AddressInfo).port}/`);
    await page.getByRole('link', { name: 'Continue' }).click();
    await expect(heading(page, 'Before you start')).toBeVisible();
    await expect(page.getByText('How much debt does Wipro have?')).toBeVisible();
    // Skipping leaves it in the box for later.
    await page.waitForLoadState('networkidle');
    await agree(page);
    await page.getByRole('link', { name: 'Skip for now' }).click();
    await expect(page.getByLabel('Your question')).toHaveValue('How much debt does Wipro have?');
  } finally { other.close(); }
});

test('setting up is two steps, is required, and survives a reload', async ({ page }) => {
  await ownAddress(page);
  await page.goto('/signup');
  await fillSignUp(page);
  await expect(page.getByText('Step 1 of 2')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(heading(page, 'Before you start')).toBeVisible(); // the acknowledgement is required
  await agree(page);
  await expect(heading(page, 'Ask your first question')).toBeFocused();
  await expect(page.getByText(/thes[ei]s/i)).toHaveCount(0);
  await accessible(page);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(heading(page, 'Ask your first question')).toBeVisible();
  await page.getByRole('button', { name: /Compare the margins of Infosys and Wipro/ }).click();
  await expect(page.getByLabel('Your question')).toHaveValue('Compare the margins of Infosys and Wipro');
  await page.getByRole('link', { name: 'Skip for now' }).click();
  await expect(page).toHaveURL(/\/ask$/);
});

test('someone on the way to another page goes there after one step', async ({ page }) => {
  await ownAddress(page);
  await page.goto('/signup');
  await fillSignUp(page);
  await page.goto('/screener');
  await expect(page).toHaveURL(/\/welcome\?next=%2Fscreener/);
  await page.waitForLoadState('networkidle');
  await expect(page.getByText(/^Step/)).toHaveCount(0);
  await agree(page);
  await expect(page).toHaveURL(/\/screener$/);
});

test('a question that cannot be sent stays in the box', async ({ page }) => {
  await ownAddress(page);
  await page.goto('/signup');
  await fillSignUp(page);
  await agree(page);
  await page.route('**/api/copilot', (route) => route.abort());
  await page.getByLabel('Your question').fill('How much debt does Wipro have?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('could not reach the site');
  await expect(page.getByLabel('Your question')).toHaveValue('How much debt does Wipro have?');
  await expect(page.getByRole('button', { name: 'Ask', exact: true })).toBeEnabled();
});
