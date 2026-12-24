import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// These need a seeded database: scripts/seed.ts loads the 12 companies.
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];
const accessible = async (page: Page) => expect((await new AxeBuilder({ page: page as unknown as AxePage }).analyze()).violations).toEqual([]);
const demo = (page: Page) => page.getByRole('region', { name: 'Example: a question and its board' });
const pick = (page: Page, name: string) => page.getByRole('group', { name: 'Choose an example question' }).getByRole('button', { name }).click();

test('the first screen shows a question with its board in real figures, and asks nothing of other sites', async ({ page }) => {
  const seen: string[] = [];
  page.on('request', (r) => { if (!/^(data|blob):/.test(r.url()) && new URL(r.url()).hostname !== 'localhost') seen.push(r.url()); });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Ask about a company\./);
  await expect(demo(page).getByRole('region', { name: 'Operating margin (EBIT): Infosys and Wipro' })).toBeVisible();
  await expect(demo(page).getByText('Added a chart of net margin')).toBeVisible();
  await expect(demo(page).getByRole('link', { name: /^Infosys/ }).first()).toHaveAttribute('href', /^https:\/\/www\.sec\.gov\//);
  // The thesis tracker is not what this product is sold on.
  await expect(page.getByText(/thes[ei]s|write down why/i)).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  expect(seen).toEqual([]);
});

test('the replay types the question, fills the board step by step, and ends', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/', { waitUntil: 'networkidle' });
  const board = demo(page), chart = board.getByRole('region', { name: 'Operating margin (EBIT): Infosys and Wipro' }), line = board.getByText('Added a chart of operating margin (EBIT)');
  // It never starts by itself.
  await expect(board).toHaveAttribute('data-replay', 'still');
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await board.getByRole('button', { name: 'Watch it fill' }).click();
  await expect(board).toHaveAttribute('data-replay', 'playing');
  await expect(chart).toBeHidden();
  await expect(line).toBeHidden();
  await expect(line).toBeVisible();
  await expect(chart).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height); // nothing below it moves
  await expect(board).toHaveAttribute('data-replay', 'still', { timeout: 15_000 });
  await page.waitForTimeout(1500);
  await expect(board).toHaveAttribute('data-replay', 'still'); // once, not in a loop
});

test('the replay can be cut short', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/', { waitUntil: 'networkidle' });
  await pick(page, 'How have HDFC Bank’s bad loans changed?');
  await demo(page).getByRole('button', { name: 'Show it finished' }).click();
  await expect(demo(page)).toHaveAttribute('data-replay', 'still');
  await expect(demo(page).getByRole('region', { name: 'Gross bad loans: HDFC Bank' })).toBeVisible();
});

test('with less motion the board is there at once and nothing plays', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(demo(page).getByRole('button', { name: 'Watch it fill' })).toBeHidden();
  await pick(page, 'What if Infosys’s margins fall to 18%?');
  expect(await demo(page).getAttribute('data-replay')).toBe('still');
  await expect(demo(page).getByText(/Added a what-if for Infosys with operating margin 18%/)).toBeVisible();
  await expect(demo(page).getByText('Your assumptions, not a forecast.', { exact: true })).toBeVisible();
});

test('a question typed on the page goes to sign-up, also before scripts', async ({ browser }) => {
  for (const javaScriptEnabled of [true, false]) {
    const context = await browser.newContext({ javaScriptEnabled });
    const page = await context.newPage();
    await page.goto('/');
    await page.getByLabel('Ask your own question').fill('How much debt does Wipro have?');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/signup\?callbackUrl=/);
    await expect(page.getByText('How much debt does Wipro have?')).toBeVisible();
    await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/login\?callbackUrl=%2Fask%3Fq%3DHow/);
    await context.close();
  }
});

test('a figure opens its source, and the board changes by order', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^Infosys Revenue/ }).click();
  const source = page.getByRole('region', { name: 'Source', exact: true });
  await expect(source).toContainText('Infosys: Revenue, year to Mar 20');
  await expect(source.getByRole('link', { name: /Open the source/ })).toHaveAttribute('href', /^https:\/\/www\.sec\.gov\//);
  const talk = page.getByRole('region', { name: 'Change the board by talking' });
  await talk.getByRole('button', { name: 'Add Apple' }).click();
  await expect(talk.getByText('Added Apple')).toBeVisible();
  await expect(talk.getByRole('region', { name: 'Revenue growth (YoY): Infosys, Wipro and Apple' })).toBeVisible();
  await talk.getByRole('button', { name: 'Undo' }).click();
  await expect(talk.getByRole('region', { name: 'Revenue growth (YoY): Infosys and Wipro' })).toBeVisible();
});

test('a what-if is worked out in the browser and asks the server for nothing', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const region = page.getByRole('region', { name: 'Try your own what-if' });
  const calls: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/')) calls.push(r.url()); });
  const profit = region.getByRole('row', { name: /^Operating profit/ });
  const before = await profit.innerText();
  await region.getByRole('textbox', { name: 'Operating margin' }).fill('25');
  await page.keyboard.press('Enter');
  await expect(region.getByText(/operating margin 25%/i).first()).toBeVisible();
  await expect.poll(() => profit.innerText()).not.toBe(before);
  expect(calls).toEqual([]);
});

test('says what is covered today and that it is not registered', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '12 companies today, and any report you bring' })).toBeVisible();
  await expect(page.getByText('A made-up page, to show how reading works')).toBeVisible();
  await expect(page.getByText('An example plan, written by us')).toBeVisible();
  await page.getByText('Is this investment advice?').click();
  // The tests run with a made-up registration number, which then stands where "is not registered" would.
  await expect(page.getByText(/^No\. It is a tool for your own research.*(is not registered with SEBI|SEBI Research Analyst registration)/)).toBeVisible();
});

for (const theme of ['light', 'dark']) {
  test(`passes accessibility checks and never scrolls sideways, ${theme}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((t) => localStorage.setItem('theme', t), theme);
    await page.goto('/', { waitUntil: 'networkidle' });
    for (const width of [320, 360, 390, 820, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${width} px`).toBeLessThanOrEqual(0);
    }
    await accessible(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await pick(page, 'What if Infosys’s margins fall to 18%?');
    await accessible(page);
  });
}

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the board is already drawn', async ({ page }) => {
    await page.goto('/');
    await expect(demo(page).getByRole('region', { name: 'Operating margin (EBIT): Infosys and Wipro' })).toBeVisible();
    await expect(demo(page).getByText('21.1%').first()).toBeVisible();
  });
});
