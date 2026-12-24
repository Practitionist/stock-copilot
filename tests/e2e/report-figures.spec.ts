import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type AddressInfo } from 'node:net';
import { expect, test as base, type Page } from '@playwright/test';
import { testReports } from '../fixtures/reports/layouts';
import { accessible, post, signUp } from './privacy.support';

/**
 * From an annual report to a board. The production build stores uploads only in private cloud storage, so this spec
 * starts the same build once more in development mode, which keeps them on this machine.
 */
const test = base.extend<object, { site: string }>({
  site: [async ({}, provide) => {
    // A free one: a fixed number may belong to another program, whose answers would look like ours.
    const port = await new Promise<number>((resolve) => { const probe = createServer().listen(0, () => { const { port: free } = probe.address() as AddressInfo; probe.close(() => resolve(free)); }); });
    const url = `http://localhost:${port}`;
    const server: ChildProcess = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port)], { env: { ...process.env, NODE_ENV: 'development', NEXT_PUBLIC_APP_URL: url, BLOB_READ_WRITE_TOKEN: '', AI_GATEWAY_API_KEY: '' }, stdio: 'ignore' });
    try {
      for (let i = 0; ; i += 1) { if (await fetch(`${url}/api/health`).then((r) => r.ok, () => false)) break; if (i > 60) throw new Error('The test server did not start'); await new Promise((r) => setTimeout(r, 500)); }
      await provide(url);
    } finally { server.kill(); }
  }, { scope: 'worker', timeout: 60_000 }],
  baseURL: async ({ site }, provide) => provide(site),
});
test.describe.configure({ mode: 'serial', timeout: 120_000 });

const REPORT = testReports().find((r) => r.name.includes('manufacturing'))!;
const COMPANY = 'NSE:SUNPHARMA';

async function uploadReport(page: Page, pdf: Uint8Array): Promise<void> {
  await page.goto(`/documents?company=${encodeURIComponent(COMPANY)}`);
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Report', { exact: true }).setInputFiles({ name: 'Annual report 2025.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) });
  await page.getByRole('button', { name: 'Upload' }).click();
  await page.getByRole('link', { name: /Get its figures/ }).click();
  await expect(page).toHaveURL(/\/figures$/);
}

test('upload a report, compare it with the page, correct it, confirm it, and see it on a board', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await signUp(page, 'report');
  await uploadReport(page, REPORT.pdf);
  await page.getByRole('button', { name: 'Read the figures' }).click();
  await expect(page.getByRole('heading', { name: 'Group accounts (consolidated)' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'All checks passed. Not in use yet.' })).toBeVisible();

  // A line points at its place on the page, by keyboard as well.
  const revenue = page.locator('li[data-line="revenue"]');
  await expect(revenue).toContainText('₹32,553.5 crore');
  await expect(revenue).toContainText('3,25,535 | 2,79,164');
  await revenue.getByRole('button').first().focus();
  await page.keyboard.press('Enter');
  const picture = page.getByRole('img', { name: /Page 4\. Marked: Revenue, 3,25,535 and 2,79,164/ });
  await expect(picture).toBeVisible();
  await expect(page.locator('[data-mark]')).toHaveCount(3);
  // The marked place holds ink: the page was drawn, and the mark is on the figure.
  await expect.poll(() => picture.evaluate((c: HTMLCanvasElement) => {
    const mark = c.parentElement!.querySelector<HTMLElement>('[data-mark]:last-of-type')!, k = c.width / c.clientWidth;
    const d = c.getContext('2d')!.getImageData(mark.offsetLeft * k, mark.offsetTop * k, mark.offsetWidth * k, mark.offsetHeight * k).data;
    let dark = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 128) dark += 1;
    return dark / (d.length / 4);
  })).toBeGreaterThan(0.03);
  await accessible(page);

  // A wrong correction is noticed. The right one passes.
  await page.getByRole('button', { name: 'Change Total assets' }).click();
  const field = page.locator('li[data-line="totalAssets"]').getByLabel('FY2025, as printed');
  await field.fill('12,34');
  await expect(page.getByText('Type the figure as it is printed')).toBeVisible();
  await field.fill('9,92,989');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(/checks failed\./)).toBeVisible();
  await page.getByRole('button', { name: 'Confirm all and use' }).click();
  await expect(page.getByRole('dialog', { name: 'Some checks failed' })).toBeVisible();
  await page.getByRole('button', { name: 'Look again' }).click();
  await page.getByRole('button', { name: 'Change Total assets' }).click();
  await field.fill('4,92,989');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('All checks passed. Not in use yet.')).toBeVisible();

  // Not one figure is used before this.
  const board = async () => (await (await page.request.get(`/api/boards/${id}`)).json()) as { companies: { coverage: boolean }[]; blocks: { data: { series: { values: number[] }[] } | null; notes: string[] }[] };
  const { id, version } = await post<{ id: string; version: number }>(page, '/api/boards', { companyIds: [COMPANY] });
  await post(page, `/api/boards/${id}/operations`, { expectedVersion: version, operations: [{ op: 'addBlock', block: { type: 'chart', kind: 'bars', metricKeys: ['revenue'] } }] });
  expect((await board()).blocks[0].data).toBeNull();

  await page.getByRole('button', { name: 'Confirm all and use' }).click();
  await expect(page.getByText('In use for you only.')).toBeVisible();
  const now = await board();
  expect(now.blocks[0].data!.series[0].values).toEqual([279_164e6, 325_535e6]);
  expect(now.blocks[0].notes.join()).toContain('from your report. Only you see these figures');

  // The answer uses them and says so. This server has no AI key, so the figures are picked by rules.
  await page.getByRole('link', { name: /^Ask about/ }).click();
  await expect(page).toHaveURL(/\/ask\?company=/);
  await page.waitForLoadState('networkidle');
  await page.getByRole('textbox').last().fill('How did revenue change?');
  await page.keyboard.press('Enter');
  await page.getByText('The figures with their sources').click(); // the board shows them, so in the chat they wait behind one line
  await expect(page.getByText(/32,553\.5/).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });

  // Someone else, signed in on the same site, gets nothing.
  const stranger = await context.browser()!.newContext({ baseURL: new URL(page.url()).origin });
  const other = await stranger.newPage();
  await signUp(other, 'stranger');
  const documentId = ((await (await page.request.get('/api/documents')).json()) as { documents: { id: string }[] }).documents[0].id;
  // The frame of the page is already on its way when we find out, so the address itself answers 200.
  await other.goto(`/documents/${documentId}/figures`);
  await expect(other.getByRole('heading', { name: /not find|not found|does not exist/i })).toBeVisible();
  expect(await other.content()).not.toMatch(/Annual report 2025|3,25,535/);
  for (const path of ['figures', 'file']) expect((await other.request.get(`/api/documents/${documentId}/${path}`)).status()).toBe(404);
  expect((await other.request.get(`/api/boards/${id}`)).status()).toBe(404);
  expect(await (await other.request.get(`/api/companies/${encodeURIComponent(COMPANY)}`)).text()).not.toMatch(/325535/);
  await stranger.close();

  // Deleting the document empties the board and leaves it standing.
  await page.goto('/documents');
  await page.getByRole('button', { name: /^Delete Annual report/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Nothing uploaded yet.')).toBeVisible();
  expect((await board()).blocks[0].data).toBeNull();
  expect(errors).toEqual([]);
});

test('from a question we cannot answer to a report, back to the question, and a shared board without its figures', async ({ page, context }) => {
  await signUp(page, 'report');
  await page.goto('/ask', { waitUntil: 'networkidle' });
  const box = page.getByRole('textbox', { name: 'Your question' });
  await box.fill('Compare the revenue of Sun Pharma and Infosys');
  await box.press('Enter');
  const add = page.getByRole('region', { name: 'Chat' }).getByRole('link', { name: 'Add its annual report' });
  await expect(add).toBeVisible({ timeout: 30_000 });
  await accessible(page);
  const asked = new URL(page.url()).pathname;
  await add.click();
  await expect(page.getByRole('link', { name: 'Back to your question' })).toHaveAttribute('href', `${asked}?again=1`);
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Report', { exact: true }).setInputFiles({ name: 'Annual report 2025.pdf', mimeType: 'application/pdf', buffer: Buffer.from(REPORT.pdf) });
  await page.getByRole('button', { name: 'Upload' }).click();
  // The next step opens by itself.
  await page.getByRole('button', { name: 'Read the figures' }).click();
  await page.getByRole('button', { name: 'Confirm all and use' }).click();
  await expect(page.getByText('In use for you only.')).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'Back to your question' }).last().click();
  await expect(page).toHaveURL(new RegExp(`${asked}\\?again=1$`));
  await page.waitForLoadState('networkidle');

  // The question waits in the box. Asked again, it has the figures, and nothing asks for the report any more.
  await expect(box).toHaveValue('Compare the revenue of Sun Pharma and Infosys');
  await expect(page.getByRole('link', { name: 'Add its annual report' })).toHaveCount(0);
  await box.press('Enter');
  await expect(page.getByRole('button', { name: 'Copy with sources' })).toHaveCount(2, { timeout: 30_000 });
  await expect(page.getByText(/32,553\.5/).first()).toBeAttached();

  const { boards: [{ id }] } = await (await page.request.get('/api/boards')).json() as { boards: { id: string }[] };
  let board = await (await page.request.get(`/api/boards/${id}`)).json() as { version: number };
  board = await post(page, `/api/boards/${id}/operations`, { expectedVersion: board.version, operations: [{ op: 'addBlock', block: { type: 'scenario', companyId: COMPANY, years: 3, assumptions: { revenueGrowth: 7 } } }, { op: 'addBlock', block: { type: 'chart', kind: 'line', metricKeys: ['operating_margin'], companyIds: ['NSE:INFY'] } }] });
  expect(JSON.stringify(board)).toContain('325535000000');
  const view = await (await page.request.get(`/api/boards/${id}/share`)).json() as { leftOut: { blockId: string }[] };
  const made = await post<{ path: string }>(page, `/api/boards/${id}/share`, { expectedVersion: board.version, days: null, leftOut: view.leftOut.map((b) => b.blockId) });
  expect(view.leftOut.length).toBeGreaterThan(1);

  const outside = await context.browser()!.newContext({ baseURL: new URL(page.url()).origin });
  const stranger = await outside.newPage();
  const bodies: Promise<string>[] = [];
  stranger.on('response', (r) => { if (r.url().startsWith(new URL(page.url()).origin)) bodies.push(r.text().catch(() => '')); });
  await stranger.goto(made.path, { waitUntil: 'networkidle' });
  await expect(stranger.getByRole('heading', { level: 2, name: /Operating margin/ })).toBeVisible();
  for (const text of [...await Promise.all(bodies), await stranger.content()]) expect(text).not.toMatch(/32,553|3,25,535|325535|32553|279164|Annual report 2025|from your report/);
  await outside.close();
});

test('a document without statements says so', async ({ page }) => {
  await signUp(page, 'report');
  const { drawPdf } = await import('../fixtures/reports/pdf');
  const { prose } = await import('../fixtures/reports/print');
  await uploadReport(page, drawPdf([prose(Array.from({ length: 12 }, (_, i) => `Sentence ${i} about the plants, the people and the plans of the company in words only.`))]));
  await page.getByRole('button', { name: 'Read the figures' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'scans, we cannot read them yet' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await accessible(page);
});
