import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ownAddress } from './privacy.support';

// The axe package resolves its own copy of Playwright's types.
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];
const accessible = async (page: Page) => expect((await new AxeBuilder({ page: page as unknown as AxePage }).analyze()).violations).toEqual([]);
test.setTimeout(90_000);
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
async function signUp(page: Page) {
  await ownAddress(page);
  await page.goto('/signup', { waitUntil: 'networkidle' });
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
}

test('setting up is required, survives a reload and leads to a first company', async ({ page }) => {
  await signUp(page);
  // Nothing else opens until it is done, and the place asked for is remembered.
  await page.goto('/theses');
  await expect(page).toHaveURL(/\/welcome\?next=%2Ftheses/);
  await page.goto('/welcome', { waitUntil: 'networkidle' });
  await expect(heading(page, 'Before you start')).toBeVisible();
  await accessible(page);

  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).not.toHaveURL(/step=2/);
  await expect(heading(page, 'Before you start')).toBeVisible(); // the acknowledgement is required
  await page.getByRole('checkbox', { name: /I understand/ }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(heading(page, 'Make it fit you')).toBeVisible();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(heading(page, 'Make it fit you')).toBeVisible();
  await page.getByRole('button', { name: 'Skip this' }).click();
  await expect(heading(page, 'Add a company you own or follow')).toBeVisible();

  await page.getByRole('main').getByRole('combobox').fill('TCS');
  await page.getByRole('option', { name: /Tata Consultancy/ }).click();
  // The choice is confirmed, the person moves on, and the keyboard is where the new screen starts.
  const picked = heading(page, 'Tata Consultancy Services Limited is your first company');
  await expect(picked).toBeFocused();
  await expect(page.getByText('On your watchlist.')).toBeVisible();
  await expect(page.getByText('We do not have figures for Tata Consultancy Services Limited yet')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  await accessible(page);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(picked).toBeVisible();
  await page.getByRole('link', { name: 'Write why I own it' }).click();
  await expect(page).toHaveURL(/\/theses\/new\?company=NSE/);
  await expect(page.getByText('Tata Consultancy Services Limited').first()).toBeVisible();
  await page.goto('/watchlists');
  await expect(page.getByText(/Tata Consultancy/).first()).toBeVisible();
});
