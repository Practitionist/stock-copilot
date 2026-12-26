import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { Client } from 'pg';
import { accessible, signUp, type Person } from './privacy.support';

const sql = async (text: string, values: unknown[] = []) => { const db = new Client({ connectionString: process.env.DATABASE_URL }); await db.connect(); try { return (await db.query(text, values)).rows; } finally { await db.end(); } };
/** Owns HDFC Bank and Infosys, watches Wipro and TCS, of which we have no figures. */
async function withCompanies(person: Person) {
  const [{ id }] = await sql('SELECT id FROM better_auth_users WHERE email = $1', [person.email]), p = randomUUID(), w = randomUUID();
  await sql('INSERT INTO investor_portfolios (id, user_id, name) VALUES ($1, $2, $3)', [p, id, 'My shares']);
  for (const i of ['NSE:INFY', 'NSE:HDFCBANK']) await sql('INSERT INTO holdings (id, portfolio_id, instrument_id, quantity, avg_cost, updated_at) VALUES ($1, $2, $3, 10, 1000, now())', [randomUUID(), p, i]);
  await sql('INSERT INTO watchlists (id, user_id, name) VALUES ($1, $2, $3)', [w, id, 'Watching']);
  for (const [n, i] of ['NSE:TCS', 'NSE:WIPRO'].entries()) await sql(`INSERT INTO watchlist_items (watchlist_id, instrument_id, added_at) VALUES ($1, $2, now() + $3 * interval '1 second')`, [w, i, n]);
  return id as string;
}
const seen = (page: Page) => page.waitForResponse((r) => r.url().endsWith('/api/whats-new/seen') && r.status() === 200);
/** Moves the last look three days back, and for HDFC Bank to before its newest year was here. */
async function threeDaysLater(userId: string) {
  await sql(`UPDATE company_looks SET visit_at = visit_at - interval '3 days' WHERE user_id = $1`, [userId]);
  await sql(`UPDATE company_looks SET state = jsonb_set(state, '{years}', (SELECT jsonb_object_agg(key, '2025-03-31') FROM jsonb_each(state->'years'))) WHERE user_id = $1 AND instrument_id = 'NSE:HDFCBANK'`, [userId]);
}

test('a first visit shows the newest year and says so, a second one only what came after', async ({ page }) => {
  test.slow();
  const id = await withCompanies(await signUp(page));
  await page.goto('/portfolio');
  await expect(page.getByText('See what changed in the newest year of your companies.')).toBeVisible();
  let shown = seen(page);
  await page.getByRole('link', { name: 'What’s new' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'What’s new' })).toBeVisible();
  await expect(page.getByText('This is your first look.')).toBeVisible();
  // The person's own order, and each change with its size.
  expect(await page.getByRole('main').getByRole('heading', { level: 2 }).allInnerTexts()).toEqual(['HDFC Bank', 'Infosys', 'Wipro', 'Companies we have no figures for']);
  const bank = page.getByRole('region', { name: 'HDFC Bank' });
  await expect(bank.getByRole('heading', { name: /Figures for the year to/ })).toBeVisible();
  await expect(bank.getByText(/(?:up|down) [\d.]+(?: points|%) from /).first()).toBeVisible();
  // Bad loans come first for a bank, to the second decimal.
  await expect(bank.getByRole('listitem').filter({ hasText: /points|%/ }).getByRole('listitem').first()).toContainText(/Gross bad loans.*[\d.]+%, down 0\.18 points from 1\.33%/);
  await expect(page.getByRole('main')).not.toContainText(/\b(?:you should|buy|sell)\b/i);
  await accessible(page);
  await shown;

  shown = seen(page);
  await page.reload();
  await expect(page.getByText('This is your first look.')).toBeVisible();
  await shown;

  await threeDaysLater(id);
  await page.goto('/portfolio');
  await expect(page.getByText('1 of your companies has something new since you last looked.')).toBeVisible();
  await page.getByRole('link', { name: 'What’s new' }).click();
  await expect(page.getByText(/^1 company has something new since you last looked on/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'HDFC Bank' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Nothing new' })).toContainText('Infosys and Wipro.');
  await page.emulateMedia({ colorScheme: 'dark' });
  await accessible(page);
});

test('someone who follows nothing is told where to start', async ({ page }) => {
  await signUp(page);
  await page.goto('/portfolio/whats-new');
  await expect(page.getByText('Nothing to follow yet')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add what you own' })).toBeVisible();
  await accessible(page);
});

test('the page can be walked by keyboard, in the order it is read, and every stop can be seen', async ({ page, isMobile }) => {
  test.skip(isMobile, 'A phone has no Tab key.');
  await withCompanies(await signUp(page));
  await page.goto('/portfolio/whats-new');
  await expect(page.getByText('This is your first look.')).toBeVisible();
  const links = page.getByRole('main').getByRole('link'), names = await links.evaluateAll((all) => all.map((a) => a.textContent));
  await links.first().focus();
  const walked: (string | null)[] = [];
  for (let i = 0; i < names.length; i++) {
    const at = await page.evaluate(() => { const e = document.activeElement!, r = e.getBoundingClientRect(), s = getComputedStyle(e); return { text: e.textContent, onScreen: r.top >= 0 && r.bottom <= innerHeight, ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 || s.boxShadow !== 'none' }; });
    walked.push(at.text);
    expect(at, at.text ?? '').toMatchObject({ onScreen: true, ring: true });
    await page.keyboard.press('Tab');
  }
  expect(walked).toEqual(names);
  await page.getByRole('region', { name: 'HDFC Bank' }).getByRole('link', { name: /See every measure/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/HDFCBANK#changed$/);
});
