import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { still } from './privacy.support';

for (const path of ['/', '/pricing', '/methodology', '/methodology/answers', '/corrections', '/legal/terms', '/legal/privacy', '/legal/disclaimer', '/legal/data-sources', '/legal/grievance', '/login', '/signup']) {
  test(`${path} loads, fits the screen and passes accessibility checks`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await still(page);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('legal pages say they are drafts, and the design showcase is hidden in production', async ({ page }) => {
  await page.goto('/legal/terms');
  await expect(page.getByText(/draft/i).first()).toBeVisible();
  expect((await page.goto('/dev/ui'))?.status()).toBe(404);
});
