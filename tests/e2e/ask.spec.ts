import { execFileSync } from 'node:child_process';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ownAddress, still } from './privacy.support';

/** The whole promise in one run: ask, check a source, save the reason, and hear when it stops holding. */
test.describe.configure({ mode: 'serial', timeout: 120_000 });

// The axe package resolves its own copy of Playwright's types.
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];
const accessible = async (page: Page) => { await still(page); expect((await new AxeBuilder({ page: page as unknown as AxePage }).analyze()).violations).toEqual([]); };

async function newMember(page: Page): Promise<string> {
  await ownAddress(page);
  await page.goto('/companies');
  const first = page.getByRole('main').locator('a[href="/companies/NASDAQ/AAPL"]').first();
  await expect(first, 'needs a company with figures: npm run db:seed -- --recorded').toBeVisible();
  await first.click();
  await page.waitForLoadState('networkidle');
  const name = await page.getByRole('heading', { level: 1 }).innerText();
  await page.getByRole('link', { name: 'Ask about this company' }).click();
  await expect(page).toHaveURL(/\/signup/);
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Your name').fill('E2E Person');
  await page.getByLabel('Email').fill(`e2e-${crypto.randomUUID()}@example.com`);
  await page.getByLabel('Password').fill('correct-horse-battery');
  await page.getByRole('checkbox', { name: /I accept/ }).check();
  // Sign-ups are limited to a few every ten seconds, and other specs sign people up at the same time.
  await expect(async () => {
    const create = page.getByRole('button', { name: 'Create account' });
    if (await create.isEnabled({ timeout: 500 }).catch(() => false)) await create.click();
    await expect(page).toHaveURL(/\/welcome\?next=/, { timeout: 4000 });
  }).toPass({ timeout: 40_000 });
  await page.getByRole('checkbox', { name: /I understand/ }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Skip this' }).click();
  await expect(page).toHaveURL(/\/ask\?company=/);
  await page.waitForLoadState('networkidle');
  return name;
}

/** What the ingestion job does when a result lands. Refuses to run against anything but a local database. */
function resultArrives(thesisId: string) {
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!['localhost', '127.0.0.1', 'postgres'].includes(url.hostname)) throw new Error('This test only writes to a local database');
  const code = `
    const { db } = await import('./src/server/db.ts');
    const { thesisService } = await import('./src/server/thesis/index.ts');
    const id = ${JSON.stringify(thesisId)};
    // Moving this person's own limit has the same effect as a worse result, without touching shared figures.
    await db.thesisClaim.updateMany({ where: { thesisId: id, kind: 'METRIC' }, data: { threshold: 1e6 } });
    const { instrumentId } = await db.thesis.findUniqueOrThrow({ where: { id } });
    await thesisService.recheckForInstrument(instrumentId, 'e2e:' + crypto.randomUUID());
    await db.$disconnect(); process.exit(0);`;
  execFileSync(process.execPath, ['--conditions=react-server', '--import', 'tsx', '--input-type=module', '-e', code], { stdio: 'pipe', timeout: 60_000 });
}

test('ask, open a source, save a thesis, check it again, get told', async ({ page }) => {
  const name = await newMember(page);

  const box = page.getByRole('textbox', { name: 'Your question' });
  await box.fill('How have revenue and profit');
  await box.press('Shift+Enter');
  await expect(box).toHaveValue('How have revenue and profit\n');
  await box.pressSequentially('changed over the last two years?');
  await box.press('Enter');
  const save = page.getByRole('link', { name: 'Save as thesis' });
  await expect(save).toBeVisible({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/ask\/[^?]+$/);
  await expect(page.locator('[data-block]').first()).toBeAttached(); // the board comes in beside the answer
  await expect(page.getByRole('main')).not.toContainText(/\.\.| \| |sec-edgar/);
  await accessible(page);

  // The board shows the figures, so in the chat they wait behind one line.
  await page.getByText('The figures with their sources').click();
  await page.getByRole('button', { name: /^Source 1:/ }).first().click();
  await expect(page.getByRole('dialog', { name: 'Source' })).toContainText(/as of/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload();
  await expect(save).toBeVisible(); // the answer is stored

  await save.click();
  await expect(page).toHaveURL(/\/theses\/new/);
  await page.waitForLoadState('networkidle');
  await page.getByLabel(/Why do you own/).fill('It keeps most of what it earns.');
  await page.getByRole('button', { name: 'Add another measure' }).click();
  await page.getByLabel('Measure').selectOption('net_margin');
  await page.getByRole('textbox', { name: /Your limit/ }).fill('abc');
  await page.getByRole('button', { name: 'Save and check now' }).click();
  await expect(page.getByText('Enter your limit as a number.')).toBeVisible();
  await page.getByRole('textbox', { name: /Your limit/ }).fill('-900');
  await expect(page.getByText(/^This holds while net margin is .* or more\. Now: /)).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Save and check now' }).click();
  await expect(page).toHaveURL(/\/theses\/(?!new)[^/]+$/);
  await expect(page.getByRole('heading', { level: 1, name: `Why I own ${name}` })).toBeVisible();
  await expect(page.getByText('The reasons we could check still hold.')).toBeVisible();

  await page.getByRole('button', { name: 'Check again now' }).click();
  await expect(page.getByText(/Checked\. This thesis is intact, the same as before\./)).toBeVisible();
  await accessible(page);

  // The hourly limit is explained in words. The answer is stood in for, so the test does not use the limit up.
  await page.route('**/recheck', (route) => route.fulfill({ status: 429, json: { error: { code: 'RATE_LIMITED', message: 'Too many requests.' } } }));
  await page.getByRole('button', { name: 'Check again now' }).click();
  await expect(page.getByText(/You can run 5 checks an hour/)).toBeVisible();

  resultArrives(new URL(page.url()).pathname.split('/').at(-1)!);
  await page.goto('/inbox', { waitUntil: 'networkidle' });
  await expect(page.getByRole('main').getByText('1 unread')).toBeVisible();
  await accessible(page);
  await page.getByRole('link', { name: /one of your reasons no longer holds/ }).click();
  await expect(page.getByText('At least one reason does not meet your limit.')).toBeVisible();
  await page.getByText(/^Earlier checks/).click();
  await expect(page.getByRole('main').getByText('Intact').first()).toBeVisible();
  // Opening the message marks it as read in the background.
  await expect(async () => { await page.goto('/inbox'); await expect(page.getByText('Everything is read.')).toBeVisible({ timeout: 1000 }); }).toPass({ timeout: 15_000 });
});

test('an address that is not yours says so at once, a debt question about a bank is answered, and Ask says when AI is not agreed to', async ({ page }) => {
  await newMember(page); // this person did not agree to AI
  await expect(page.getByText(/AI writing is off because you have not agreed to it/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Turn on AI answers' })).toBeVisible();

  await page.goto('/ask/00000000-0000-4000-8000-000000000000');
  await expect(page.getByRole('heading', { name: 'We could not find this conversation' })).toBeVisible({ timeout: 2000 });
  await expect(page.getByText('Opening your question')).toHaveCount(0);

  await page.goto('/ask?company=NSE:HDFCBANK', { waitUntil: 'networkidle' });
  const box = page.getByRole('textbox', { name: 'Your question' });
  await box.fill('karza kitna hai');
  await box.press('Enter');
  const main = page.getByRole('main');
  await expect(main.getByText(/Debt ratios are not a useful measure for a bank/)).toBeVisible({ timeout: 30_000 });
  for (const measure of ['Borrowings', 'Deposits', 'Equity to assets']) await expect(main.getByRole('rowheader', { name: measure })).toBeVisible();
  await expect(main).not.toContainText(/could not match|CASA/);
  await accessible(page);
});

test('a dropped connection is picked up with the same request, and a run can be stopped', async ({ page }) => {
  await newMember(page);
  const sse = (...events: object[]) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');
  const started = { type: 'started', runId: 'run-1', conversationId: 'conv-1' };
  const keys: string[] = [];
  await page.route('**/api/copilot', async (route) => {
    keys.push(route.request().postDataJSON().idempotencyKey);
    const cut = keys.length === 1;
    await route.fulfill({ contentType: 'text/event-stream', body: cut ? sse(started, { type: 'progress', stage: 'reading', label: 'Reading reported numbers' })
      : sse(started, { type: 'done', runId: 'run-1', message: { type: 'error', message: 'A stored result.', charged: false } }) });
  });
  const box = page.getByRole('textbox', { name: 'Your question' });
  await box.fill('What changed this year?');
  await box.press('Enter');
  await expect(page.getByText('The connection dropped. Reconnecting.')).toBeVisible();
  await expect(page.getByText('A stored result.').last()).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);

  // Pressing Stop before the run has an id must still reach the server once it has one.
  await page.unroute('**/api/copilot');
  let release = () => undefined as void;
  const held = new Promise<void>((r) => { release = r; });
  await page.route('**/api/copilot', async (route) => { await held; await route.fulfill({ contentType: 'text/event-stream', body: sse({ ...started, runId: 'run-2' }) }); });
  let stopped = '';
  await page.route('**/api/runs/*', async (route) => { stopped = `${route.request().method()} ${new URL(route.request().url()).pathname}`; await route.fulfill({ json: { message: { type: 'error', message: 'This answer was stopped.', charged: false } } }); });
  await box.fill('And the year before?');
  await box.press('Enter');
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByText('Stopped.', { exact: true }).last()).toBeVisible({ timeout: 1000 });
  await expect(page.getByRole('button', { name: 'Ask', exact: true })).toBeVisible();
  release();
  await expect(page.getByText('This answer was stopped.').last()).toBeVisible();
  expect(stopped).toBe('DELETE /api/runs/run-2');
});

test('a passage opens the same words, and a refresh keeps a question that is still being answered', async ({ page }) => {
  await newMember(page);
  const box = page.getByRole('textbox', { name: 'Your question' });
  await box.fill('What does it say about industrial accidents and tariffs?');
  await box.press('Enter');
  await page.waitForURL(/\/ask\/[0-9a-f-]{36}$/, { timeout: 2000 });
  await page.reload();
  await expect(page.getByRole('link', { name: 'Save as thesis' })).toBeVisible({ timeout: 60_000 });
  // On a phone the board, with quotes of its own, is on the other tab.
  const quotes = page.getByRole('region', { name: 'Chat' }).locator('figure');
  for (let i = 0; i < await quotes.count(); i += 1) {
    const shown = await quotes.nth(i).locator('blockquote').innerText();
    await quotes.nth(i).getByRole('button', { name: /^Source/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Source' });
    await expect(sheet.locator('mark').first()).toBeVisible();
    expect((await sheet.locator('mark').allInnerTexts()).join('\n')).toBe(shown);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  }
  await box.fill('a'.repeat(2050));
  await expect(page.getByText(/50 characters too long/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ask', exact: true })).toBeDisabled();
});
