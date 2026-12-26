import { execFileSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import type { ResolvedBoard } from '../../src/contracts/index.ts';
import { accessible, ownAddress, post, signUp } from './privacy.support';

/** Scenario, plan and sharing. The plan is shown on /dev/ui/boards, which only our own test servers have, because making one needs an AI key. */
test.describe.configure({ timeout: 90_000 });
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

const COMPANY = 'NSE:INFY';
async function boardWith(page: Page, ...blocks: object[]): Promise<ResolvedBoard> {
  const made = await post<ResolvedBoard>(page, '/api/boards', { companyIds: [COMPANY] });
  return post<ResolvedBoard>(page, `/api/boards/${made.id}/operations`, { expectedVersion: made.version, operations: blocks.map((block) => ({ op: 'addBlock', block })) });
}
const open = (page: Page, board: ResolvedBoard) => page.goto(`/ask/${board.conversationId}?view=board`, { waitUntil: 'networkidle' });
/** A button of its own on a desktop, inside a menu on a phone. */
async function openShare(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: 'Share', exact: true }), menu = page.getByRole('button', { name: 'Share or save this board' });
  await expect(button.or(menu).filter({ visible: true })).toBeVisible();
  if (await button.isVisible()) return button.click();
  await menu.click();
  await page.getByRole('menuitem', { name: 'Share' }).click();
}
/** Switches the link on and returns its address. */
async function shareIt(page: Page, button: string | RegExp): Promise<string> {
  await openShare(page);
  await page.getByRole('button', { name: button }).click();
  await expect(page.getByText('Copy it now, because it is shown only once.')).toBeVisible();
  return page.getByRole('textbox', { name: 'Link', exact: true }).inputValue();
}

test('a scenario is changed on the board and worked out by the server', async ({ page }) => {
  await signUp(page);
  const board = await boardWith(page, { type: 'scenario', companyId: COMPANY, years: 3, assumptions: { operatingMargin: 18 } });
  await open(page, board);
  const block = page.getByRole('group', { name: 'What if: Infosys' });
  await expect(block.getByText('Your assumptions, not a forecast.')).toBeVisible();
  await expect(block.getByText('Operating margin 18%, for 3 years.', { exact: false }).first()).toBeVisible();
  const margin = block.getByRole('textbox', { name: 'Operating margin' });
  await expect(margin).toHaveValue('18');
  const profit = block.getByRole('row', { name: /^Operating profit/ }).getByRole('cell').last();
  // 20.158, growing as it did over three years (3.44% a year), x 18%.
  await expect(profit).toHaveText('4.02');

  await margin.fill('lots');
  await margin.press('Enter');
  await expect(block.getByText('Enter a number, for example 12.5.')).toBeVisible();
  await margin.press('Escape');
  await expect(margin).toHaveValue('18');
  await page.route('**/operations', async (route) => { await new Promise((r) => setTimeout(r, 400)); await route.continue(); });
  // One field applies on Enter, the next when it is left, while the first may still be on its way.
  await margin.fill('25');
  await margin.press('Enter');
  const growth = block.getByRole('textbox', { name: 'Revenue growth a year' });
  await growth.fill('−5');
  await block.getByRole('button', { name: 'More assumptions' }).click();
  await expect(block.getByText('Revenue falls 5% a year, operating margin 25%, for 3 years.', { exact: false }).first()).toBeVisible();
  await expect(margin).toHaveValue('25');
  await block.getByLabel('Years ahead').selectOption('1');
  // 20.158 x 0.95 x 25%.
  await expect(profit).toHaveText('4.79');
  // Its accounts do not show capital spending, so that is said once and not guessed. The person can fill it in.
  await expect(block.getByRole('row', { name: /^Free cash flow/ })).toContainText('Needs capital spending, which its accounts do not show');
  await expect(block.getByRole('button', { name: 'Free cash flow' })).toHaveCount(0);
  await block.getByRole('button', { name: 'About capital spending' }).click();
  await expect(page.getByText(/do not show what it spent on buildings/)).toBeVisible();
  await page.keyboard.press('Escape');
  const spending = block.getByRole('textbox', { name: 'Capital spending' });
  await spending.fill('2');
  await spending.press('Enter');
  await expect(block.getByRole('row', { name: /^Free cash flow/ }).getByRole('cell').last()).toHaveText(/^\d+\.\d\d$/);
  await expect(block.getByRole('button', { name: 'Free cash flow' })).toBeVisible();
  await accessible(page);
  await noSideScroll(page);

  // It was saved, with nothing but the assumptions.
  const saved = await page.evaluate(async (id) => (await fetch(`/api/boards/${id}`)).json(), board.id) as ResolvedBoard;
  expect(saved.board.blocks).toEqual([{ id: 'b1', type: 'scenario', companyId: COMPANY, years: 1, assumptions: { revenueGrowth: -5, operatingMargin: 25, capex: 2 } }]);
});

test('a plan is changed and approved once', async ({ page }) => {
  await signUp(page);
  const sent: { plan?: { id: string; steps: string[] } }[] = [];
  let release = () => undefined as void;
  const held = new Promise<void>((r) => { release = r; });
  await page.route('**/api/copilot', async (route) => {
    sent.push(route.request().postDataJSON());
    await held;
    await route.fulfill({ contentType: 'text/event-stream', body: [{ type: 'started', runId: 'r', conversationId: 'c' }, { type: 'done', runId: 'r', message: { type: 'error', message: 'Stand-in.', charged: false } }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') });
  });
  await page.goto('/dev/ui/boards', { waitUntil: 'networkidle' });
  const plan = page.getByRole('region', { name: 'Plan for your report' });
  await expect(plan.getByText('Nothing has been looked up yet and nothing has been used up.')).toBeVisible();
  await accessible(page);
  await plan.getByRole('button', { name: 'Remove step 2' }).click();
  await expect(plan.getByRole('textbox')).toHaveCount(3);
  await plan.getByRole('button', { name: 'Add a step' }).click();
  await expect(plan.getByRole('textbox', { name: 'Step 4' })).toBeFocused();
  await page.keyboard.type('Read what they say about hiring');
  await plan.getByRole('textbox', { name: 'Step 1' }).fill('Look up margins only');
  await plan.getByRole('button', { name: 'Start the report' }).dblclick();
  await expect(page.getByText('The plan you approved')).toBeVisible();
  release();
  await expect(page.getByRole('button', { name: 'Start the report' })).toHaveCount(0);
  expect(sent).toHaveLength(1);
  expect(sent[0].plan).toEqual({ id: 'demo-plan', steps: ['Look up margins only', 'Compare how much each company depends on its biggest clients', 'Check the accounts of both for warning signs', 'Read what they say about hiring'] });
  await noSideScroll(page);
});

test('a link opens signed out, can be copied to an account, and stops when it is switched off', async ({ page, browser }) => {
  const owner = await signUp(page);
  const board = await boardWith(page, { type: 'tiles', metricKeys: ['revenue', 'operating_margin'] }, { type: 'chart', kind: 'line', metricKeys: ['operating_margin'] }, { type: 'scenario', companyId: COMPANY, years: 3, assumptions: { operatingMargin: 18 } });
  await open(page, board);
  const address = await shareIt(page, 'Switch the link on');
  await accessible(page);

  const stranger = await (await browser.newContext()).newPage();
  await ownAddress(stranger);
  const response = await stranger.goto(address, { waitUntil: 'networkidle' });
  expect(response!.status()).toBe(200);
  const headers = response!.headers();
  expect(headers['x-robots-tag']).toContain('noindex');
  expect(headers['cache-control']).toContain('no-store');
  expect(headers['referrer-policy']).toBe('same-origin');
  await expect(stranger.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(stranger.getByRole('heading', { level: 1, name: 'Infosys' })).toBeVisible();
  await expect(stranger.getByText(/This is not investment advice/)).toBeVisible();
  await expect(stranger.getByText(/Assumptions chosen by the person who shared this/)).toBeVisible();
  await expect(stranger.getByRole('region', { name: 'Sources' }).getByRole('listitem').first()).toContainText('Infosys: Yearly report to the US regulator');
  await expect(stranger.getByText('All other assumptions are as reported in the last accounts, or worked out from them.')).toBeVisible();
  await expect(stranger.getByRole('textbox')).toHaveCount(0);
  const html = await stranger.content();
  for (const secret of [owner.name, owner.email, board.id, board.conversationId]) expect(html).not.toContain(secret);
  await accessible(stranger);
  await noSideScroll(stranger);
  await expect(stranger.getByRole('link', { name: /^Open in / })).toHaveAttribute('href', /^\/login\?callbackUrl=%2Fs%2F/);

  // Signed in as someone else, the same page offers a copy.
  await signUp(stranger, 'reader');
  await stranger.goto(address, { waitUntil: 'networkidle' });
  await stranger.getByRole('button', { name: /^Open in / }).click();
  await expect(stranger).toHaveURL(/\/ask\/[\w-]+$/);
  const copies = await stranger.evaluate(async () => (await fetch('/api/boards')).json()) as { boards: { title: string; blockCount: number }[] };
  expect(copies.boards).toMatchObject([{ title: 'Infosys', blockCount: 3 }]);

  await page.getByRole('button', { name: 'Switch off' }).click();
  await expect(page.getByText('The link is off. It no longer opens the board.')).toBeVisible();
  const gone = await stranger.goto(address);
  expect(gone!.status()).toBe(404);
  await expect(stranger.getByRole('heading', { level: 1, name: 'This link does not open a board' })).toBeVisible();
  await expect(stranger.getByText(/may have been switched off/)).toBeVisible();
  await accessible(stranger);
  await stranger.context().close();
});

/** Puts a private document in this person's account, as an upload does. Refuses to run against anything but a local database. */
function uploadFor(email: string, text: string): string {
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!['localhost', '127.0.0.1', 'postgres'].includes(url.hostname)) throw new Error('This test only writes to a local database');
  const code = `
    const { db } = await import('./src/server/db.ts');
    const { id } = await db.user.findUniqueOrThrow({ where: { email: ${JSON.stringify(email)} } });
    const f = await db.filing.create({ data: { ownerUserId: id, instrumentId: ${JSON.stringify(COMPANY)}, type: 'OTHER', title: 'Private memo', source: 'upload', licence: 'USER', status: 'INDEXED', chunks: { create: { ordinal: 0, text: ${JSON.stringify(text)}, tokenCount: 9 } } }, include: { chunks: true } });
    console.log(f.chunks[0].id);
    await db.$disconnect(); process.exit(0);`;
  return execFileSync(process.execPath, ['--conditions=react-server', '--import', 'tsx', '--input-type=module', '-e', code], { encoding: 'utf8', timeout: 60_000 }).trim().split('\n').at(-1)!;
}

test('an upload on a board never leaves the account, and the owner is told', async ({ page, browser }) => {
  const SECRET = 'The secret plant opens in Pune next spring.';
  const owner = await signUp(page);
  const chunkId = uploadFor(owner.email, SECRET);
  const board = await boardWith(page, { type: 'chart', kind: 'line', metricKeys: ['operating_margin'] }, { type: 'quotes', passages: [{ chunkId, from: 0, to: SECRET.length, of: SECRET.length }] }, { type: 'note', text: `My own view: ${SECRET}` });
  expect(JSON.stringify(board.blocks)).toContain(SECRET);
  await open(page, board);
  await openShare(page);
  const dialog = page.getByRole('dialog', { name: 'Share this board' });
  await expect(dialog.getByRole('heading', { name: 'Left out' })).toBeVisible();
  await expect(dialog.getByText('It quotes a document that only you can read.')).toBeVisible();
  await expect(dialog.getByText('It is your own note.')).toBeVisible();
  await accessible(page);
  await dialog.getByRole('button', { name: 'Share without these 2 parts' }).click();
  const address = await page.getByRole('textbox', { name: 'Link', exact: true }).inputValue();

  const stranger = await (await browser.newContext()).newPage();
  await ownAddress(stranger);
  const bodies: string[] = [];
  stranger.on('response', (r) => { if (r.url().startsWith(new URL(address).origin)) void r.text().then((t) => bodies.push(t)).catch(() => undefined); });
  await stranger.goto(address, { waitUntil: 'networkidle' });
  await expect(stranger.getByRole('heading', { level: 2, name: /Operating margin/ })).toBeVisible();
  for (const text of [...bodies, await stranger.content()]) for (const secret of ['secret plant', 'Private memo', 'My own view']) expect(text).not.toContain(secret);
  await stranger.context().close();

  // The owner's own PDF page has everything, and says so.
  await page.goto(`/boards/${board.id}/print`);
  await expect(page.getByText(SECRET).first()).toBeVisible();
  await expect(page.getByText(/This PDF holds your own notes/)).toBeVisible();
});

test('the whole story: ask, change the board, a what-if, share it, open it signed out, switch it off', async ({ page, browser }) => {
  await signUp(page);
  await page.goto('/ask', { waitUntil: 'networkidle' });
  // An example asks at once, and what it costs stays in sight.
  await expect(page.getByText(/will not use your allowance/)).toBeVisible();
  await page.getByRole('button', { name: 'Compare the margins of Infosys and Wipro' }).click();
  await expect(page).toHaveURL(/\/ask\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('button', { name: 'Copy with sources' })).toBeVisible({ timeout: 30_000 });
  const phone = await page.getByRole('tab', { name: 'Board' }).isVisible();
  const show = async (side: 'Chat' | 'Board') => { if (phone) await page.getByRole('tab', { name: side }).click(); };
  const say = async (text: string) => { await show('Chat'); const box = page.getByRole('textbox', { name: 'Your question' }); await box.fill(text); await box.press('Enter'); };
  await show('Board');
  await expect(page.getByRole('heading', { level: 1, name: 'Infosys and Wipro: margins' }).or(page.getByText('Infosys and Wipro: margins').first())).toBeVisible();
  await expect(page.getByText('Operating margin (EBIT): Infosys and Wipro').first()).toBeVisible();

  await say('Remove Wipro');
  await expect(page.getByText('Removed Wipro').first()).toBeVisible();
  await say('What if Infosys margins fall to 18%?');
  await expect(page.getByText(/Added a what-if for Infosys/).first()).toBeVisible();
  await show('Board');
  const scenario = page.getByRole('group', { name: 'What if: Infosys' });
  const margin = scenario.getByRole('textbox', { name: 'Operating margin' });
  await expect(margin).toHaveValue('18');
  await margin.fill('16');
  await margin.press('Enter');
  await expect(scenario.getByText('Operating margin 16%, for 3 years.')).toBeVisible();
  await accessible(page);
  await noSideScroll(page);

  const address = await shareIt(page, 'Switch the link on');
  const stranger = await (await browser.newContext()).newPage();
  await ownAddress(stranger);
  await stranger.goto(address, { waitUntil: 'networkidle' });
  await expect(stranger.getByText('Operating margin 16%, for 3 years.')).toBeVisible();
  await expect(stranger.getByRole('heading', { level: 2, name: 'Operating margin (EBIT): Infosys' })).toBeVisible();
  await expect(stranger.getByRole('main')).not.toContainText('Wipro');
  await accessible(stranger);

  await page.getByRole('button', { name: 'Switch off' }).click();
  await expect(page.getByText('The link is off. It no longer opens the board.')).toBeVisible();
  expect((await stranger.goto(address))!.status()).toBe(404);
  await stranger.context().close();
});
