import { expect, test as base, type Page } from '@playwright/test';
import { testReports } from '../fixtures/reports/layouts';
import { FakeStorage } from '../fixtures/storage/server';
import { signUp } from './privacy.support';
import { withServer } from './server.support';

/** As in production: the browser sends a report straight to the private file store, across sites, and our server reads it from there. */
const test = base.extend<object, { store: FakeStorage; site: string }>({
  store: [async ({}, provide) => { const store = await new FakeStorage().start(); await provide(store); await store.stop(); }, { scope: 'worker' }],
  site: [async ({ store }, provide) => withServer(store.env(), provide), { scope: 'worker', timeout: 60_000 }],
  baseURL: async ({ site }, provide) => provide(site),
});
test.describe.configure({ mode: 'serial', timeout: 90_000 });

const REPORT = Buffer.from(testReports()[0].pdf);
const choose = (page: Page, buffer: Buffer) => page.getByLabel('Report', { exact: true }).setInputFiles({ name: 'Annual report.pdf', mimeType: 'application/pdf', buffer });
/** The made-up address that sign-up gives each person would go to the file store too, which rightly refuses unknown headers. */
const enter = async (page: Page) => { await signUp(page, 'files'); await page.context().setExtraHTTPHeaders({}); };
const upload = (page: Page) => page.getByRole('button', { name: 'Upload', exact: true }).click();

test('a report goes straight to storage, is read, downloaded and deleted', async ({ page, store }) => {
  const problems: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  await enter(page);
  const policy = (await page.goto('/documents', { waitUntil: 'networkidle' }))!.headers()['content-security-policy'];
  expect(policy).toContain(` ${store.url}`);
  await choose(page, REPORT);
  await page.getByRole('button', { name: 'Upload', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'Download Annual report' })).toBeVisible();
  // The button has nothing to send now, so the keyboard is on what it just made.
  await expect(page.getByRole('link', { name: 'Annual report', exact: true })).toBeFocused();
  const sent = store.requests.filter((r) => r.method === 'PUT' && r.path.startsWith('reports/incoming/'));
  expect(sent.map((r) => r.body.equals(REPORT))).toEqual([true]);
  expect(sent[0].path).toMatch(/^reports\/incoming\/[^/]+\/[0-9a-f-]{36}\.pdf$/);
  expect(store.rules).toEqual([{ origins: [new URL(page.url()).origin], methods: ['PUT'], headers: ['content-type'] }]);
  expect(store.keys().map((k) => k.split('/')[0])).toEqual(['uploads']);
  const file = await page.request.get((await page.getByRole('link', { name: 'Download Annual report' }).getAttribute('href'))!);
  expect((await file.body()).equals(REPORT)).toBe(true);
  await page.getByRole('button', { name: 'Delete Annual report' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Nothing uploaded yet.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your documents' })).toBeFocused();
  expect(store.keys()).toEqual([]);
  expect(problems).toEqual([]);
});

test('says what went wrong, and the next try works', async ({ page, store }) => {
  await enter(page);
  await page.goto('/documents', { waitUntil: 'networkidle' });
  await choose(page, Buffer.from('<html>not a report</html>'));
  await upload(page);
  await expect(page.getByText(/not a PDF/)).toBeVisible();
  expect(store.keys()).toEqual([]);

  await choose(page, REPORT);
  // The link ends between being given and being used.
  await page.route('**/api/documents/upload-token', async (route) => { const response = await route.fetch(); store.linkAge = 31; await route.fulfill({ response }); }, { times: 1 });
  await upload(page);
  await expect(page.getByText('The file could not be stored. Please try again.')).toBeVisible();

  store.linkAge = 0;
  store.down = true;
  await upload(page);
  await expect(page.getByText(/could not reach the file store/)).toBeVisible();
  store.down = false;
  await upload(page);
  await expect(page.getByRole('link', { name: 'Download Annual report' })).toBeVisible();
});
