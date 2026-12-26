import { expect, test, type ConsoleMessage, type Page } from '@playwright/test';
import pg from 'pg';
import { accessible, ownAddress, signUp, still } from './privacy.support';
import { withServer } from './server.support';

/** Every refusal by the content policy, from the browser's own event and from its console. */
async function watchPolicy(page: Page): Promise<string[]> {
  const refused: string[] = [];
  await page.exposeFunction('__refused', (what: string) => { refused.push(what); });
  await page.addInitScript(() => { document.addEventListener('securitypolicyviolation', (e) => { void (window as unknown as { __refused: (s: string) => void }).__refused(`${e.violatedDirective} ${e.blockedURI} on ${location.pathname}`); }); });
  page.on('console', (m: ConsoleMessage) => { if (/Content Security Policy/i.test(m.text())) refused.push(m.text()); });
  return refused;
}

test('nothing the site uses is refused by its content policy, and an injected script is', async ({ page }) => {
  test.slow();
  const refused = await watchPolicy(page);
  for (const path of ['/', '/pricing', '/login', '/companies/NASDAQ/AAPL']) await page.goto(path, { waitUntil: 'networkidle' });
  await signUp(page);
  for (const path of ['/boards', '/ask?company=NASDAQ%3AAAPL', '/portfolio', '/settings', '/documents', '/screener', '/watchlists']) {
    const response = await page.goto(path, { waitUntil: 'networkidle' });
    expect(response!.headers()['content-security-policy']).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  }
  // The page's own scripts ran: the theme button works.
  await page.goto('/boards', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Account menu/ }).click();
  await page.getByRole('menuitem', { name: /Dark theme/ }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  expect(refused).toEqual([]);
  await page.evaluate(() => { const s = document.createElement('div'); s.innerHTML = '<img src=x onerror="window.__ran = true">'; document.body.append(s); });
  await expect.poll(() => refused.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => '__ran' in window)).toBe(false);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`follows a ${scheme} device from the first paint, and saving preferences changes nothing by itself`, async ({ browser, baseURL }) => {
    test.slow();
    const context = await browser.newContext({ colorScheme: scheme, baseURL });
    const page = await context.newPage();
    // The class at the moment the header first exists, before anything is painted.
    await page.addInitScript(() => { new MutationObserver((_, o) => { if (document.querySelector('header')) { (window as unknown as { __first: string }).__first = document.documentElement.className; o.disconnect(); } }).observe(document, { childList: true, subtree: true }); });
    const dark = () => page.evaluate(() => document.documentElement.classList.contains('dark'));
    await page.goto('/');
    expect(await page.evaluate(() => (window as unknown as { __first: string }).__first.split(' ').includes('dark'))).toBe(scheme === 'dark');
    await signUp(page);
    const save = async () => { await page.getByRole('button', { name: 'Save preferences' }).click(); await expect(page.getByText('Preferences saved').first()).toBeVisible(); }; // two saves close together show two notes
    await page.goto('/settings', { waitUntil: 'networkidle' });
    await expect(page.getByLabel('Appearance')).toHaveValue('system');
    await save();
    await page.waitForTimeout(500);
    expect(await dark()).toBe(scheme === 'dark');
    // Chosen from the menu: Settings shows it, and saving something else keeps it.
    const other = scheme === 'dark' ? 'light' : 'dark';
    await page.getByRole('button', { name: /Account menu/ }).click();
    await page.getByRole('menuitem', { name: new RegExp(`${other} theme`, 'i') }).click();
    await expect(page.getByLabel('Appearance')).toHaveValue(other);
    await page.reload({ waitUntil: 'networkidle' });
    await save();
    await page.waitForTimeout(500);
    expect(await dark()).toBe(other === 'dark');
    await page.getByLabel('Appearance').selectOption('system');
    await save();
    await expect.poll(dark).toBe(scheme === 'dark');
    await context.close();
  });
}

test('a script that fails to arrive offers a reload instead of a page with dead buttons', async ({ page }) => {
  let failed = false;
  await page.route(/\/_next\/static\/.*\.js/, (route) => { if (failed) return route.continue(); failed = true; return route.fulfill({ status: 502, body: 'bad gateway' }); });
  await page.goto('/signup');
  const note = page.getByRole('alert').filter({ hasText: 'Part of this page did not load' });
  await expect(note).toBeVisible();
  await note.getByRole('button', { name: 'Reload' }).click();
  await expect(note).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Create account' })).toBeEnabled();
});

test('Tab moves through the public header in the order it is seen', async ({ page }) => {
  await page.goto('/pricing', { waitUntil: 'networkidle' });
  const seen: { x: number; y: number }[] = [];
  for (let i = 0; i < 8; i += 1) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => { const e = document.activeElement!; const r = e.getBoundingClientRect(); return e.closest('header') ? { x: r.x, y: Math.round(r.y / 30) } : null; });
    if (at) seen.push(at);
  }
  expect(seen.length).toBe(6);
  expect(seen).toEqual([...seen].sort((a, b) => a.y - b.y || a.x - b.x));
});

test('theses are under More, not in the main menu, and still open', async ({ page }) => {
  await signUp(page);
  await page.goto('/ask', { waitUntil: 'networkidle' });
  const menu = page.getByRole('navigation', { name: 'Main' });
  await expect(menu.getByRole('link', { name: 'Companies' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Theses', exact: true })).toHaveCount(0);
  await menu.getByRole('button', { name: 'More' }).click();
  await page.getByRole('link', { name: 'Theses', exact: true }).click();
  await expect(page).toHaveURL(/\/theses$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('on a short screen the bars scroll away with the page', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.setViewportSize({ width: 640, height: 400 });
  await page.goto('/ask', { waitUntil: 'networkidle' });
  const stuck = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => { const s = getComputedStyle(e); return ['fixed', 'sticky'].includes(s.position) && e.getBoundingClientRect().height > 20 && e.getBoundingClientRect().width > 300; }).map((e) => e.tagName));
  expect(stuck).toEqual([]);
});

test('a signed-in person is never shown the sign-in form, and signing up leads to setting up', async ({ page }) => {
  await ownAddress(page);
  await page.goto('/signup?callbackUrl=%2Fbilling', { waitUntil: 'networkidle' });
  await page.getByLabel('Your name').fill('E2E Person');
  await page.getByLabel('Email').fill(`e2e-${crypto.randomUUID()}@example.com`);
  await page.getByLabel('Password').fill('correct-horse-battery');
  await page.getByRole('checkbox', { name: /I accept/ }).check();
  await expect(async () => {
    const create = page.getByRole('button', { name: 'Create account' });
    if (await create.isEnabled({ timeout: 500 }).catch(() => false)) await create.click();
    await expect(page).toHaveURL(/\/welcome\?next=%2Fbilling/, { timeout: 4000 });
  }).toPass({ timeout: 40_000 });
  for (const path of ['/login', '/signup']) { await page.goto(path); await expect(page).toHaveURL(/\/welcome/); }
  await page.goto('/');
  await expect(page.getByRole('banner').getByRole('link', { name: 'Open app' })).toBeVisible();
});

test('someone who opened hundreds of screens in an hour is told how long to wait, not that something broke', async ({ page }) => {
  const { email } = await signUp(page);
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!['localhost', '127.0.0.1', 'postgres'].includes(url.hostname)) throw new Error('This test only writes to a local database');
  const db = new pg.Client({ connectionString: url.toString() });
  await db.connect();
  await db.query(`INSERT INTO better_auth_rate_limits (id, key, count, last_request) SELECT gen_random_uuid()::text, 'app:views:' || id, 600, $2 FROM better_auth_users WHERE email = $1`, [email, Date.now()]);
  await db.end();
  for (const path of ['/portfolio', '/watchlists', '/theses', '/inbox', '/screener']) {
    await page.goto(path);
    await expect(page.getByRole('status').filter({ hasText: /^Too many requests\. Please wait .* and try again\.$/ })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(/wrong/);
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  }
});

test('at 200% zoom the main menu is on screen at once, early for the keyboard, and names what is under More', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.setViewportSize({ width: 640, height: 400 });
  for (const path of ['/portfolio', '/ask']) {
    await page.goto(path, { waitUntil: 'networkidle' });
    const menu = page.getByRole('navigation', { name: 'Main' });
    await expect(menu.getByRole('link', { name: 'Portfolio' })).toBeInViewport({ ratio: 1 });
    await expect(menu.getByRole('button', { name: 'More' })).toBeInViewport({ ratio: 1 });
    await expect(menu.getByRole('button', { name: 'More' })).toHaveAccessibleDescription(/theses.*watchlists.*settings/i);
    await expect(menu.getByRole('button', { name: 'More' })).not.toHaveAccessibleDescription(/portfolio/i);
  }
  // Skip link, then the menu.
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement!.closest('nav')?.getAttribute('aria-label'))).toBe('Main');
  // On a narrower screen there is no room for Portfolio in the bar, so More says it holds it.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' })).toHaveAccessibleDescription(/portfolio/i);
  // A wide, low window has the side bar, whole.
  await page.setViewportSize({ width: 1280, height: 400 });
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More' })).toBeInViewport({ ratio: 1 });
});

for (const scheme of ['light', 'dark'] as const) {
  test(`the highlighted item of the account menu stands out, ${scheme}`, async ({ browser, baseURL }) => {
    test.slow();
    const context = await browser.newContext({ colorScheme: scheme, baseURL });
    const page = await context.newPage();
    await signUp(page);
    await page.goto('/companies', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Account menu/ }).focus();
    await page.keyboard.press('Enter');
    const item = page.getByRole('menuitem', { name: 'Settings' });
    await expect(item).toHaveAttribute('data-highlighted', '');
    await still(page);
    // The ring against what is around it, measured from the pixels the browser would paint.
    const contrast = await item.evaluate((e) => {
      const paint = (colour: string) => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!; c.fillStyle = colour; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const light = (rgb: number[]) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
      const ring = /((?:oklch|oklab|lab|lch|rgba?|color)\([^)]*\))[^,]*inset/.exec(getComputedStyle(e).boxShadow)?.[1];
      if (!ring) return 0;
      const [a, b] = [light(paint(ring)), light(paint(getComputedStyle(e.closest('[role=menu]')!).backgroundColor))].sort((x, y) => y - x);
      return (a + 0.05) / (b + 0.05);
    });
    expect(contrast, await item.evaluate((e) => getComputedStyle(e).boxShadow)).toBeGreaterThanOrEqual(3);
    // Nothing of the open menu, or of the page behind it, is outside a named place.
    await accessible(page);
    await context.close();
  });
}

test('forgot password and grievance are honest without a contact address, and show it once it is set', async ({ page }) => {
  await page.goto('/forgot-password');
  await expect(page.getByText(/password cannot be reset yet on this test version/i)).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'grievance page' })).toHaveCount(0);
  await page.goto('/legal/grievance');
  await expect(page.getByText(/no contact address.*published yet/i)).toBeVisible();
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
  await withServer({ GRIEVANCE_CONTACT_EMAIL: 'help@example.com', GRIEVANCE_OFFICER_NAME: 'Test Officer' }, async (url) => {
    for (const path of ['/forgot-password', '/legal/grievance']) {
      await page.goto(`${url}${path}`);
      await expect(page.getByRole('main')).toContainText('Test Officer');
      await expect(page.getByRole('main').getByRole('link', { name: 'help@example.com' })).toHaveAttribute('href', 'mailto:help@example.com');
    }
  });
});
