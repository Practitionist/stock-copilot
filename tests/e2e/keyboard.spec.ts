import { expect, test, type Locator, type Page } from '@playwright/test';
import { ownAddress, post, signUp } from './privacy.support';

/** After a press that takes its own button away, the keyboard must land somewhere near, never at the top of the page. */
test('the keyboard stays where the work is after watching, removing and saving', async ({ page }) => {
  test.slow();
  await signUp(page);
  for (const path of ['/companies/NASDAQ/AAPL', '/companies/NASDAQ/MSFT']) {
    await page.goto(path, { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Watch' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('link', { name: 'Watching' })).toBeFocused();
  }

  await page.goto('/watchlists', { waitUntil: 'networkidle' });
  const removes = page.getByRole('button', { name: /^Remove .* from / });
  await expect(removes).toHaveCount(2);
  await removes.first().focus();
  await page.keyboard.press('Enter');
  await expect(removes).toHaveCount(1);
  await expect(removes).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(removes).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: /^Add a company to/ })).toBeFocused();

  const rename = page.getByRole('button', { name: /^Rename or delete/ });
  await rename.click();
  await page.getByRole('dialog').getByLabel('Name').fill('To read');
  await page.getByRole('dialog').getByRole('button', { name: 'Save name' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'To read', exact: true })).toBeVisible();
  await expect(rename).toBeFocused();

  await page.goto('/settings', { waitUntil: 'networkidle' });
  const save = page.getByRole('button', { name: 'Save name' });
  await save.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Name saved')).toBeVisible();
  await expect(save).toBeFocused();

  await page.goto('/compare?ids=NASDAQ:AAPL,NASDAQ:MSFT', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Remove Apple Inc. from the comparison' }).focus();
  await page.keyboard.press('Enter');
  const last = page.getByRole('button', { name: 'Remove Microsoft Corp from the comparison' });
  await expect(page.getByRole('button', { name: /from the comparison$/ })).toHaveCount(1);
  await expect(last).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('combobox', { name: 'Add a company' })).toBeFocused();
});

test('a deleted screen can be brought back', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.goto('/screener?run=1&f=roe:GTE:15', { waitUntil: 'networkidle' });
  for (const name of ['One', 'Two']) {
    await page.getByLabel('Save this screen as').fill(name);
    await page.getByRole('button', { name: 'Save screen' }).click();
    await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
    await expect(page.getByLabel('Save this screen as')).toBeFocused();
  }
  await page.getByRole('button', { name: 'Delete saved screen Two' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'Two', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete saved screen One' })).toBeFocused();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('link', { name: 'Two', exact: true })).toHaveAttribute('href', /f=roe%3AGTE%3A15/);
});

test('a password change takes the other sessions off the list', async ({ page, browser }) => {
  test.slow();
  const person = await signUp(page);
  const other = await (await browser.newContext({ baseURL: test.info().project.use.baseURL })).newPage();
  await ownAddress(other);
  await other.goto('/login');
  await post(other, '/api/auth/sign-in/email', { email: person.email, password: person.password });
  await page.goto('/settings', { waitUntil: 'networkidle' });
  const others = page.getByRole('button', { name: 'Sign out', exact: true });
  await expect(others).toHaveCount(1);
  await page.getByLabel('Current password').fill(person.password);
  await page.getByLabel('New password').fill(`${person.password}-new`);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Password changed')).toBeVisible();
  await expect(others).toHaveCount(0);
  await expect(page.getByText('This device', { exact: true })).toHaveCount(1);
  await other.context().close();
});

const press = async (page: Page, control: Locator) => { await control.focus(); await page.keyboard.press('Enter'); };

test('renaming and sharing a board leave the keyboard on the button that started it', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.goto('/ask', { waitUntil: 'networkidle' });
  const question = page.getByRole('textbox', { name: 'Your question' });
  await question.fill('Give me an overview of Infosys');
  await question.press('Enter');
  await expect(page.locator('[data-block]').first()).toBeAttached({ timeout: 30_000 });
  const tab = page.getByRole('tab', { name: /^Board/ });
  if (await tab.isVisible()) await tab.click();

  const rename = page.getByRole('button', { name: 'Rename the board' });
  for (const name of ['First name', 'Second name']) {
    await press(page, rename);
    await page.getByLabel('Name of the board').fill(name);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
    await expect(page.getByText('Saving')).toHaveCount(0);
    await expect(rename).toBeFocused();
  }

  const more = page.getByRole('button', { name: 'Share or save this board' });
  const phone = await more.isVisible();
  const opener = phone ? more : page.getByRole('button', { name: 'Share', exact: true });
  const open = async () => {
    await press(page, opener);
    if (phone) await press(page, page.getByRole('menuitem', { name: 'Share' }));
    await expect(page.getByRole('dialog')).toBeVisible();
  };
  for (let i = 0; i < 2; i += 1) {
    await open();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(opener).toBeFocused();
  }
  await open();
  const on = page.getByRole('button', { name: /^(Switch the link on|Share without)/ });
  // The new address takes the keyboard as it appears. A frame later the person may have moved on, and would be pulled back.
  await page.evaluate(() => { const real = window.requestAnimationFrame, held: FrameRequestCallback[] = []; window.requestAnimationFrame = (f) => held.push(f); Object.assign(window, { letFramesGo: () => { window.requestAnimationFrame = real; held.forEach((f) => real(f)); } }); });
  await press(page, on);
  await expect(page.getByRole('textbox', { name: 'Link', exact: true })).toBeFocused();
  const copy = page.getByRole('dialog').getByRole('button', { name: /^Copy/ });
  await copy.focus();
  await page.evaluate(() => (window as unknown as { letFramesGo: () => void }).letFramesGo());
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(copy).toBeFocused();
  await press(page, page.getByRole('button', { name: 'Switch off' }));
  await expect(on).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();

  await page.goto('/boards', { waitUntil: 'networkidle' });
  const options = page.getByRole('button', { name: /^Options for / });
  await press(page, options);
  await press(page, page.getByRole('menuitem', { name: 'Rename' }));
  const box = page.getByLabel('Name of the board');
  await expect(box).toBeFocused();
  await box.fill('Third name');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Options for Third name' })).toBeFocused();
});

test('a new list, an import and a consent switch keep the keyboard near the work', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.goto('/watchlists', { waitUntil: 'networkidle' });
  for (const name of ['To read', 'Later']) {
    await page.getByLabel('New watchlist').fill(name);
    await press(page, page.getByRole('button', { name: 'Create list' }));
    await expect(page.getByRole('combobox', { name: `Add a company to ${name}` })).toBeFocused();
  }
  await page.keyboard.type('AAPL');
  await expect(page.getByRole('option').first()).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /^Remove Apple/ })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Add a company to Later' })).toBeFocused();
  await press(page, page.getByRole('button', { name: 'Rename or delete Later' }));
  await press(page, page.getByRole('button', { name: 'Delete list' }));
  await expect(page.getByRole('heading', { name: 'Later' })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();

  await page.goto('/portfolio', { waitUntil: 'networkidle' });
  await page.getByLabel('Holdings file (CSV)').setInputFiles({ name: 'h.csv', mimeType: 'text/csv', buffer: Buffer.from('symbol,quantity,average price\nAAPL,2,100\n') });
  await press(page, page.getByRole('button', { name: 'Check the file' }));
  await press(page, page.getByRole('button', { name: /^Import 1 line/ }));
  const holdings = page.getByRole('heading', { level: 2, name: 'Holdings', exact: true });
  await expect(holdings).toBeFocused();
  await press(page, page.getByRole('button', { name: /^Edit or remove Apple/ }));
  await press(page, page.getByRole('dialog').getByRole('button', { name: 'Remove' }));
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();

  await page.goto('/settings/privacy', { waitUntil: 'networkidle' });
  const ai = page.getByRole('switch', { name: 'AI answers' });
  await ai.focus();
  for (const checked of [false, true]) {
    await page.keyboard.press('Space');
    await expect(ai).toBeChecked({ checked });
    await expect(ai).not.toHaveAttribute('aria-disabled', 'true');
    await expect(ai).toBeFocused();
  }
  await page.getByLabel('Nominee’s name').fill('A Person');
  await page.getByLabel('How to reach them').fill('98765 43210');
  await press(page, page.getByRole('button', { name: 'Save nominee' }));
  await press(page, page.getByRole('button', { name: 'Remove', exact: true }));
  await expect(page.getByLabel('Nominee’s name')).toBeFocused();
});

test('turning on AI answers and signing out other devices move the keyboard on', async ({ page, browser }) => {
  test.slow();
  const person = await signUp(page);
  await post(page, '/api/privacy/consents', { purpose: 'AI_PROCESSING', granted: false });
  await page.goto('/ask', { waitUntil: 'networkidle' });
  await press(page, page.getByRole('button', { name: 'Turn on AI answers' }));
  await expect(page.getByRole('textbox', { name: 'Your question' })).toBeFocused();

  const other = async () => {
    const tab = await (await browser.newContext({ baseURL: test.info().project.use.baseURL })).newPage();
    await ownAddress(tab);
    await tab.goto('/login');
    await post(tab, '/api/auth/sign-in/email', { email: person.email, password: person.password });
    await tab.context().close();
  };
  await other();
  await page.goto('/settings', { waitUntil: 'networkidle' });
  const sessions = page.getByRole('list', { name: 'Your sessions' });
  await press(page, page.getByRole('button', { name: 'Sign out', exact: true }));
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0);
  await expect(sessions).toBeFocused();
  await other();
  await page.reload({ waitUntil: 'networkidle' });
  await press(page, page.getByRole('button', { name: 'Sign out everywhere else' }));
  await expect(page.getByRole('button', { name: 'Sign out everywhere else' })).toHaveCount(0);
  await expect(sessions).toBeFocused();
});
