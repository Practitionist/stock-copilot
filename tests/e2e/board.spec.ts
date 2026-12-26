import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { EXAMPLES } from '../../src/features/copilot/examples';
import { signUp, still } from './privacy.support';

/** The workspace: a question on the left, a board on the right, and everything a person can do to it. */
test.describe.configure({ timeout: 120_000 });

type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];
/** An open menu stands outside the landmarks on purpose: it is a layer over the page. */
const accessible = async (page: Page, state: string, off: string[] = []) => { await still(page); expect((await new AxeBuilder({ page: page as unknown as AxePage }).disableRules(off).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`), state).toEqual([]); };
const question = (page: Page) => page.getByRole('textbox', { name: 'Your question' });
const block = (page: Page, heading: string | RegExp): Locator => page.locator('[data-block]').filter({ has: page.getByRole('heading', { name: heading, level: 3 }) });
/** Phones show one side at a time. */
async function look(page: Page, side: 'Chat' | 'Board') { const tab = page.getByRole('tab', { name: new RegExp(`^${side}`) }); if (await tab.isVisible()) await tab.click(); }
async function say(page: Page, text: string) { await look(page, 'Chat'); await question(page).fill(text); await question(page).press('Enter'); }
async function newBoard(page: Page, text = 'Give me an overview of Infosys') {
  await signUp(page);
  await page.goto('/ask', { waitUntil: 'networkidle' });
  await say(page, text);
  await expect(page).toHaveURL(/\/ask\/[0-9a-f-]{36}$/);
  await expect(page.locator('[data-block]').first()).toBeAttached({ timeout: 30_000 });
}

test('ask, watch the board fill, change it by chat, undo, rename and open it again', async ({ page }) => {
  await newBoard(page);
  await expect(page.getByText(/^Added a chart of revenue and net profit/)).toBeVisible();
  await look(page, 'Board');
  await expect(block(page, 'Infosys: key figures')).toContainText('$20.16 billion');
  await expect(page.getByRole('heading', { level: 2, name: 'Infosys: overview', exact: true })).toBeVisible();

  await say(page, 'add Wipro');
  await expect(page.getByText(/^Added Wipro/)).toBeVisible();
  await look(page, 'Board');
  await expect(page.getByRole('list', { name: 'Companies on this board' }).getByRole('listitem')).toHaveCount(2);
  await expect(block(page, 'Infosys and Wipro: key figures')).toContainText('Changed');

  await say(page, 'show 10 years');
  await expect(page.getByText(/^Set the board to the last 10 years/)).toBeVisible();
  await look(page, 'Board');
  await expect(page.getByLabel('Time shown')).toHaveValue('ANNUAL-10');

  await page.getByRole('button', { name: 'Undo the last change' }).click();
  await expect(page.getByLabel('Time shown')).toHaveValue('ANNUAL-8');
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(page.getByLabel('Time shown')).toHaveValue('ANNUAL-10');
  await page.getByRole('button', { name: 'Undo the last change' }).click();
  await expect(page.getByLabel('Time shown')).toHaveValue('ANNUAL-8');

  await page.getByRole('button', { name: 'Rename the board' }).click();
  await page.getByLabel('Name of the board').fill('Two IT companies');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 2, name: 'Two IT companies' })).toBeVisible();
  await expect(page.getByText('Saving')).toHaveCount(0);

  await page.goto('/ask', { waitUntil: 'networkidle' });
  await page.getByRole('link', { name: /Two IT companies/ }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Two IT companies' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByLabel('Time shown')).toHaveValue('ANNUAL-8');
  await expect(block(page, 'Infosys and Wipro: key figures')).toBeVisible();
});

test('every example question fills a board', async ({ page }) => {
  await signUp(page);
  for (const { question: q } of EXAMPLES) {
    await page.goto('/ask', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: q }).click();
    // One press asks. The box is empty again, ready for the next question.
    await expect(page.getByRole('heading', { level: 2, name: q })).toBeVisible();
    await expect(question(page)).toHaveValue('');
    await expect(page.locator('[data-block]').first(), q).toBeAttached({ timeout: 30_000 });
    await expect(page.locator('[data-block]').filter({ hasNotText: 'Not available' }).first(), q).toBeAttached();
  }
});

test('on a phone, Chat and Board are tabs and a dot says the board changed', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await newBoard(page);
  const board = page.getByRole('tab', { name: /^Board/ });
  await expect(board).toHaveAccessibleName(/changed/);
  await expect(question(page)).toBeInViewport();
  await expect(page.locator('[data-block]').first()).toBeHidden();
  await board.click();
  await expect(board).toHaveAccessibleName('Board');
  await expect(page.locator('[data-block]').first()).toBeVisible();
  // Nothing is wider than the screen, and the page itself does not scroll behind the two sides.
  expect(await page.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, document.documentElement.scrollHeight <= innerHeight + 57])).toEqual([true, true]);
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('tab', { name: 'Chat' })).toBeFocused();
  // A line of the chat leads to its block on the other tab.
  await page.getByRole('button', { name: /^Added a chart of revenue and net profit/ }).click();
  await expect(block(page, 'Revenue and net profit: Infosys')).toBeInViewport();
  await expect(block(page, 'Revenue and net profit: Infosys')).toBeFocused();
});

test('everything works from the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page);
  await page.goto('/ask', { waitUntil: 'networkidle' });
  const box = question(page);
  await box.focus();
  // "/" lists actions, "@" lists companies.
  await page.keyboard.type('/');
  await expect(page.getByRole('option', { name: /^Compare/ })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  // Someone who types on without waiting keeps every letter in its place.
  await page.keyboard.type('infos');
  await expect(box).toHaveValue('Compare @infos');
  await expect(page.getByRole('option', { name: /^Infosys/ }).first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(box).toHaveValue('Compare Infosys ');
  await expect(page.getByRole('button', { name: 'Remove Infosys' })).toBeVisible();
  await page.keyboard.type('and @wipro');
  await expect(page.getByRole('option', { name: /^Wipro/ }).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('option')).toHaveCount(0);
  await expect(box).toHaveValue('Compare Infosys and @wipro');
  await box.fill('Compare Infosys and Wipro');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-block]').first()).toBeVisible({ timeout: 30_000 });

  // The width of the chat, remembered.
  const divider = page.getByRole('separator', { name: 'Width of the chat' });
  const before = Number(await divider.getAttribute('aria-valuenow'));
  await divider.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(divider).toHaveAttribute('aria-valuenow', String(before + 4));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(divider).toHaveAttribute('aria-valuenow', String(before + 4));

  // Moving a block keeps the keyboard on it.
  const headings = page.locator('[data-block] h3');
  const [first, second] = await headings.allInnerTexts();
  await page.getByRole('button', { name: `Move ${first}` }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(headings.nth(1)).toHaveText(first);
  await expect(headings.nth(0)).toHaveText(second);
  await expect(page.getByRole('button', { name: `Move ${first}` })).toBeFocused();
  await expect(page.getByText('Saving')).toHaveCount(0);

  // Measures from the menu of a block.
  await page.getByRole('button', { name: `Options for ${first}` }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Change measures' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Change measures' });
  await dialog.getByRole('checkbox', { name: 'Revenue', exact: true }).press('Space');
  await expect(dialog.getByRole('status')).toContainText(/different units/);
  await expect(dialog.getByRole('button', { name: 'Show these' })).toBeDisabled();
  await dialog.getByRole('checkbox', { name: 'Revenue', exact: true }).press('Space');
  await dialog.getByRole('checkbox', { name: 'ROCE' }).press('Space');
  await dialog.getByRole('button', { name: 'Show these' }).press('Enter');
  await expect(block(page, /ROCE: Infosys and Wipro/)).toBeVisible();

  // Each side can be hidden, and the button that brings it back has the keyboard.
  await page.getByRole('button', { name: 'Hide the chat' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Show the chat' })).toBeFocused();
  await expect(box).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(box).toBeFocused();
  await page.getByRole('button', { name: 'Hide the board' }).press('Enter');
  await expect(page.locator('[data-block]').first()).toBeHidden();
  await expect(page.getByRole('button', { name: 'Show the board' })).toBeFocused();
  await page.keyboard.press('Enter');

  // Undo from the question box.
  await box.focus();
  await page.keyboard.type('/un');
  await page.keyboard.press('Enter');
  await expect(block(page, /ROCE: Infosys and Wipro/)).toHaveCount(0);
  await expect(box).toHaveValue('');
});

test('a block can be dragged, removed and brought back', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1600 });
  await newBoard(page);
  const headings = page.locator('[data-block] h3');
  await expect(headings).toHaveCount(5);
  await still(page);
  await page.getByRole('button', { name: 'Move Revenue and net profit: Infosys' }).dragTo(block(page, 'Infosys: key figures'));
  await expect(headings.first()).toHaveText('Revenue and net profit: Infosys');
  await page.getByRole('button', { name: 'Options for Revenue and net profit: Infosys' }).click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  await expect(headings).toHaveCount(4);
  await expect(page.getByText('Saving')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo the last change' }).click();
  await expect(headings.first()).toHaveText(/^Revenue and net profit: Infosys/);
  await page.getByRole('button', { name: 'Take Infosys off the board' }).click();
  await expect(page.getByRole('heading', { name: 'Nothing on this board yet' })).toBeVisible();
});

test('a change made somewhere else is loaded, said plainly, and can be made again', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await newBoard(page);
  await page.evaluate(async () => {
    const { boards: [b] } = await (await fetch('/api/boards')).json();
    await fetch(`/api/boards/${b.id}/operations`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ expectedVersion: b.version, operations: [{ op: 'setTitle', title: 'From another tab' }] }) });
  });
  await page.getByLabel('Time shown').selectOption('ANNUAL-5');
  const notice = page.getByRole('alert').filter({ hasText: 'changed somewhere else' });
  await expect(notice).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'From another tab' })).toBeVisible();
  await expect(page.getByLabel('Time shown')).toHaveValue('ANNUAL-8');
  await accessible(page, 'after a conflict');
  await notice.getByRole('button', { name: 'Make it again' }).click();
  await expect(notice).toHaveCount(0);
  await expect(page.getByLabel('Time shown')).toHaveValue('ANNUAL-5');

  // The connection drops: the board goes back to what is saved, and the same change can be sent again.
  await page.route('**/operations', (r) => r.abort());
  await page.getByLabel('Time shown').selectOption('ANNUAL-3');
  await expect(page.getByRole('alert').filter({ hasText: 'Your change is not saved' })).toBeVisible();
  await expect(page.getByLabel('Time shown')).toHaveValue('ANNUAL-5');
  await page.unroute('**/operations');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByLabel('Time shown')).toHaveValue('ANNUAL-3');
  await expect(page.getByRole('alert').filter({ hasText: 'not saved' })).toHaveCount(0);
});

test('boards are listed, found, renamed, and a deleted one can be brought back', async ({ page }) => {
  await newBoard(page);
  await page.goto('/ask', { waitUntil: 'networkidle' });
  await say(page, 'How have HDFC Bank’s bad loans changed?');
  await expect(page.locator('[data-block]').first()).toBeAttached({ timeout: 30_000 });
  await page.goto('/boards', { waitUntil: 'networkidle' });
  const rows = page.getByRole('main').getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await accessible(page, 'boards');
  await page.getByLabel('Search your boards').fill('hdfc');
  await expect(rows).toHaveCount(1);
  await page.getByLabel('Search your boards').fill('');
  await page.getByRole('button', { name: 'Options for Infosys' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByLabel('Name of the board').fill('My Infosys');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'My Infosys' })).toBeVisible();
  await page.getByRole('button', { name: 'Options for My Infosys' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(rows).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('link', { name: 'My Infosys' })).toBeVisible();
  // Leaving the page settles a deletion that was not undone.
  await page.getByRole('button', { name: 'Options for My Infosys' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(rows).toHaveCount(1);
  await page.goto('/portfolio');
  await expect(async () => { await page.goto('/boards'); await expect(page.getByText('1 board', { exact: true })).toBeVisible({ timeout: 2000 }); }).toPass({ timeout: 15_000 });
  await expect(page.getByRole('link', { name: 'My Infosys' })).toHaveCount(0);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`every state is accessible, ${scheme}`, async ({ browser, baseURL }) => {
    test.slow();
    const context = await browser.newContext({ colorScheme: scheme, baseURL, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await signUp(page);
    await page.goto('/boards', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'No boards yet' })).toBeVisible();
    await accessible(page, 'no boards');
    await page.goto('/ask', { waitUntil: 'networkidle' });
    await accessible(page, 'start');
    await question(page).fill('/');
    await expect(page.getByRole('option').first()).toBeVisible();
    await accessible(page, 'actions');
    await question(page).fill('@infos');
    await expect(page.getByRole('option').first()).toBeVisible();
    await accessible(page, 'companies');

    // Working: the reply is held back.
    let release = () => {};
    const held = new Promise<void>((r) => { release = r; });
    await page.route('**/api/copilot', async (r) => { await held; await r.continue(); });
    await say(page, 'Compare Infosys, Wipro and Dr. Reddy’s Laboratories');
    await expect(page.getByText('Reading your question').last()).toBeVisible();
    await accessible(page, 'working');
    release();
    await expect(page.locator('[data-block]').first()).toBeAttached({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Ask', exact: true })).toBeVisible();
    await accessible(page, 'answered, chat');
    for (const phrase of ['show the money flow', 'show the balance sheet', 'show the share price', 'show receivable days']) { await say(page, phrase); await expect(page.getByRole('button', { name: /^Added .*Show it on the board/ }).last()).toBeVisible(); await expect(page.getByRole('button', { name: 'Ask', exact: true })).toBeVisible(); }
    await look(page, 'Board');
    await expect(page.locator('[data-block="price"]').first()).toBeAttached();
    await accessible(page, 'board of many kinds');
    await page.getByRole('button', { name: /^Options for/ }).first().click();
    await accessible(page, 'menu', ['region']);
    await page.getByRole('menuitem', { name: 'Change measures' }).click();
    await expect(page.getByRole('dialog', { name: 'Change measures' })).toBeVisible();
    await accessible(page, 'measures');
    await page.keyboard.press('Escape');

    await page.goto('/ask', { waitUntil: 'networkidle' });
    await say(page, 'Tell me a joke about nothing in particular');
    await expect(page.getByText('Nothing on this board yet')).toBeAttached({ timeout: 30_000 });
    await look(page, 'Board');
    await accessible(page, 'empty board');
    await context.close();
  });
}

test('compares a bank with all private sector bank peers: in order, over the years and in one table', async ({ page }) => {
  await newBoard(page, 'Can you compare the gross NPA and the net NPA, and also the net interest margins. Compare HDFC Bank with all the other private sector bank peers.');
  await expect(page.getByText(/We do not have figures yet for Federal Bank/).first()).toBeVisible();
  await look(page, 'Board');
  await expect(page.getByRole('heading', { level: 2, name: 'HDFC Bank and 6 other banks: gross NPA, net NPA and NIM' })).toBeVisible();
  const npa = block(page, 'Gross NPA (bad loans): year to Mar 2026');
  // Lowest first, each with its figure, and the bank that was asked about is said to be the one.
  await expect(npa.getByRole('listitem')).toHaveCount(7);
  await expect(npa.getByRole('listitem').first()).toHaveText(/^HDFC Bank \(the one you asked about\)1\.15%$/);
  await expect(npa.getByRole('listitem').last()).toHaveText(/^IndusInd Bank3\.43%$/);
  await expect(npa).toContainText('Lower is better');
  await expect(block(page, 'Net interest margin (NIM): year to Mar 2026')).toContainText('Higher is better');
  const trend = block(page, 'Gross NPA (bad loans): over time').getByRole('slider');
  await trend.focus();
  await page.keyboard.press('Home');
  await expect(trend).toHaveAttribute('aria-valuetext', /2021: HDFC Bank 1\.32%.*ICICI Bank Not available/);
  const table = block(page, 'All 7 side by side: year to Mar 2026').getByRole('table');
  await expect(table.getByRole('row', { name: /^HDFC Bank/ })).toContainText('3.50%');
  await expect(block(page, 'Net NPA (after provisions): year to Mar 2026').getByRole('link', { name: /Annual report 2025-26, Kotak Mahindra Bank, page 48/ })).toHaveAttribute('href', /kotak\.bank\.in.+#page=48$/);
  // The table of a chart has the decimals of its picture.
  const net = block(page, 'Net NPA (after provisions): over time');
  await net.getByText('Table', { exact: true }).click();
  await expect(net.getByRole('table')).toContainText('0.38%'); await expect(net.getByRole('table')).not.toContainText('0.4%');
  await accessible(page, 'many banks');
  for (const scheme of ['dark', 'light'] as const) { await page.emulateMedia({ colorScheme: scheme }); await still(page); expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0); }
});

test('shows how far each bank moved, with both reports and figures that add up', async ({ page }) => {
  await newBoard(page, 'Which private bank improved its capital adequacy the most between 2025 and 2026?');
  await look(page, 'Board');
  const moved = page.locator('[data-block]').filter({ has: page.getByRole('heading', { name: /change from 2025 to 2026/ }) });
  await expect(moved.getByRole('listitem').filter({ hasText: 'Axis Bank' })).toContainText('−0.65 points');
  await expect(moved.getByRole('link', { name: /Axis Bank/ }).first()).toBeVisible();
  await moved.getByText('Table', { exact: true }).click();
  await expect(moved.getByRole('row', { name: /^Axis Bank/ })).toHaveText(/17\.07%.*16\.42%.*−0\.65 points/);
});
test('stands a bank that measures it another way beside the order, with the reason', async ({ page }) => {
  await newBoard(page, 'Rank all private banks on provision coverage');
  await look(page, 'Board');
  const b = block(page, 'Provision coverage: year to Mar 2026');
  await expect(b.getByRole('list').first().getByRole('listitem')).toHaveCount(6);
  await expect(b.getByText(/^Not in the order: Kotak Mahindra Bank, because it counts loans already written off/)).toBeVisible();
  await expect(b.getByRole('list', { name: /not in the order/ }).getByRole('listitem')).toHaveText(/^Kotak Mahindra Bank80\.5%$/);
});
test('sums up the small line of a figure with the decimals of the figure', async ({ page }) => {
  await newBoard(page, 'What is the net NPA of HDFC Bank?');
  await look(page, 'Board');
  await expect(page.locator('[data-block]').getByText('0.38%', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  const line = page.getByRole('img', { name: /Net bad loans.* by year/ }).first();
  await expect(line).toHaveAccessibleName(/0\.38%/); await expect(line).not.toHaveAccessibleName(/0\.4%/);
});

test('the date under a group of figures is true for each of them, and the report behind them is named', async ({ page }) => {
  await newBoard(page, 'HDFC Bank revenue, net profit and ROE');
  await look(page, 'Board');
  const tiles = block(page, 'HDFC Bank: key figures');
  await expect(tiles).toContainText('Figures to 31 Mar 2026.');
  await expect(tiles.getByRole('link', { name: /Annual report 2025-26/ }).first()).toBeVisible();
  await expect(tiles).not.toContainText('Mar 2025');
});

test('a company we do not have is called by its name, never answered with another of its family', async ({ page }) => {
  await signUp(page);
  await page.goto('/ask', { waitUntil: 'networkidle' });
  await say(page, 'How is HDFC Bank doing?');
  await expect(page).toHaveURL(/\/ask\/[0-9a-f-]{36}$/);
  await expect(page.locator('[data-block]').first()).toBeAttached({ timeout: 30_000 });
  await say(page, 'HDFC Life ka profit');
  await expect(page.getByRole('region', { name: 'Chat' }).getByText('We do not have HDFC Life in our list of companies yet. HDFC Bank is a different company.')).toBeVisible();
});

test('the last bar of a ranking has room above the line of its sources', async ({ page }) => {
  await newBoard(page, 'Rank all private banks on provision coverage for FY2026');
  await look(page, 'Board');
  const chart = block(page, /^Provision coverage/).first(), bar = await chart.getByRole('list').last().boundingBox(), line = await chart.getByText(/^Figures to/).boundingBox();
  expect(line!.y - (bar!.y + bar!.height)).toBeGreaterThan(12);
});

test('Back on a phone closes what is open first, and keeps the chat', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a computer has no Back button under the thumb');
  await newBoard(page, 'What was the net margin of Infosys?');
  const chat = page.url(), sources = page.getByRole('button', { name: /^All sources/ }), open = page.getByRole('dialog');
  await look(page, 'Chat');
  await sources.click();
  await expect(open).toBeVisible();
  await page.goBack();
  await expect(open).toHaveCount(0);
  expect(page.url()).toBe(chat);
  // Closed with its own button it leaves nothing behind that Back would stop at.
  await sources.click();
  await open.getByRole('button', { name: 'Close' }).click();
  await expect(open).toHaveCount(0);
  await page.goBack();
  await expect(page).not.toHaveURL(chat);
  await page.goForward();
  // A link inside a panel leads on, and Back from there comes to the chat.
  await page.goto(chat, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^More/ }).last().click();
  await open.getByRole('link', { name: /^Settings/ }).click();
  await expect(page).toHaveURL(/\/settings/);
  await page.goBack();
  await expect(page).toHaveURL(chat);
  await expect(open).toHaveCount(0);
});
