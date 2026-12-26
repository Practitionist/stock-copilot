import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test as base, type Page } from '@playwright/test';
import { CALL, EARLIER_CALL, SLIDES, YEAR_CALL } from '../fixtures/documents/made-up';
import { ANNUAL, ANNUAL_BEFORE } from '../fixtures/documents/annual';
import { linesPdf } from '../fixtures/documents/pdf';
import { drawPdf } from '../fixtures/reports/pdf';
import { FakeStorage } from '../fixtures/storage/server';
import { accessible, signUp } from './privacy.support';
import { withServer } from './server.support';

/* A made-up investor site, and our server reading from it. Answers come from rules here: no AI key is set. */
const FILES: Record<string, Uint8Array | string> = {
  'ir.example.com/q2-call.pdf': linesPdf(CALL), 'ir.example.com/q1-call.pdf': linesPdf(EARLIER_CALL), 'ir.example.com/q4-call.pdf': linesPdf(YEAR_CALL), 'ir.example.com/notes.pdf': linesPdf([['Notes on pumps', 'Revenue in FY2025 was 512 crore rupees.', ...Array.from({ length: 12 }, (_, i) => `Line ${i + 1} of a private note about how pumps are made and sold.`)]]), 'ir.example.com/y26.pdf': linesPdf(ANNUAL), 'ir.example.com/y25.pdf': linesPdf(ANNUAL_BEFORE), 'ir.example.com/slides.pdf': linesPdf(SLIDES, true), 'ir.example.com/investors': '<!doctype html><title>Investors</title>',
  'ir.example.com/scan.pdf': drawPdf([{ draws: [{ x: 40, y: 60, text: 'Page 1' }] }]), 'closed.example.com/robots.txt': 'User-agent: *\nDisallow: /', 'closed.example.com/a.pdf': linesPdf(CALL),
};
interface Site { server: Server; url: string; /** Milliseconds before an answer. */ wait: number }
const test = base.extend<object, { store: FakeStorage; site: Site; app: string }>({
  store: [async ({}, provide) => { const store = await new FakeStorage().start(); await provide(store); await store.stop(); }, { scope: 'worker' }],
  site: [async ({}, provide) => {
    const site: Site = { server: createServer((req, res) => { const f = FILES[`${req.headers.host}${req.url}`]; setTimeout(() => res.writeHead(f ? 200 : req.url === '/blocked.pdf' ? 403 : 404).end(typeof f === 'string' ? f : f && Buffer.from(f)), req.url === '/robots.txt' ? 0 : site.wait); }), url: '', wait: 0 };
    await new Promise<void>((r) => site.server.listen(0, '127.0.0.1', r));
    site.url = `http://127.0.0.1:${(site.server.address() as AddressInfo).port}`;
    await provide(site);
    site.server.closeAllConnections(); site.server.close();
  }, { scope: 'worker' }],
  app: [async ({ store, site }, provide) => withServer({ ...store.env(), FAKE_SITES: site.url, NODE_OPTIONS: '--import ./tests/e2e/fake-sites.mjs' }, provide), { scope: 'worker', timeout: 60_000 }],
  baseURL: async ({ app }, provide) => provide(app),
});
test.describe.configure({ mode: 'serial', timeout: 90_000 });
const box = (page: Page) => page.getByLabel('Your question');
const start = async (page: Page, path = '/ask') => { await signUp(page, 'docs'); await page.goto(path, { waitUntil: 'networkidle' }); };
const link = (page: Page) => page.getByLabel('Link to a PDF');

test('a link with a question in the chat is read, and answered from that document with pages and speakers', async ({ page, site }) => {
  await start(page);
  site.wait = 700;
  await box(page).fill('https://ir.example.com/q2-call.pdf What did they say about margins?');
  await box(page).press('Enter');
  await expect(page.getByText('Reading the document from ir.example.com')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'You asked: What did they say about margins?' })).toBeVisible();
  site.wait = 0;
  const chat = page.getByRole('region', { name: 'Chat' });
  await expect(chat.getByText('Our operating margin was 14.2% for the quarter, against 15.1% a year earlier.').first()).toBeVisible();
  await expect(chat.getByText(/^Ravi Menon, Chief Financial Officer \(management\), page 2/).first()).toBeVisible();
  // The document stays with the conversation, also after a reload.
  await expect(page.getByRole('button', { name: /^Stop asking about Example Pumps call transcript/ })).toBeVisible();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByRole('button', { name: /^Stop asking about Example Pumps call transcript/ })).toBeVisible();
  await page.getByRole('button', { name: /^All sources/ }).click();
  await expect(page.getByRole('dialog').getByText('Page 2 · Ravi Menon, Chief Financial Officer (management)').first()).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('link', { name: /^Open page 2/ }).first()).toHaveAttribute('href', 'https://ir.example.com/q2-call.pdf#page=2');
  await page.keyboard.press('Escape');
  await box(page).fill('What did they say about lithium?');
  await box(page).press('Enter');
  await expect(chat.getByText('We found nothing about this in the document.')).toBeVisible();
});

test('a link alone shows what it is and what can be asked', async ({ page }) => {
  await start(page);
  await box(page).fill('https://ir.example.com/slides.pdf');
  await box(page).press('Enter');
  await expect(page.getByRole('list', { name: 'What you ask about' }).getByText(/Presentation · Example Pumps Limited · period to 30 Sep 2026/)).toBeVisible();
  await expect(box(page)).toBeFocused();
  await page.getByRole('button', { name: 'What does it say about margins?' }).click();
  await expect(page.getByText(/Operating margin of 14\.2%/).first()).toBeVisible();
});

test('what cannot be read says why, and the question is kept', async ({ page }) => {
  await start(page);
  for (const [url, why] of [['https://www.nseindia.com/a.pdf', /NSE does not allow/], ['https://ir.example.com/investors', /web page, not a PDF/], ['https://closed.example.com/a.pdf', /asks programs not to open/], ['https://ir.example.com/blocked.pdf', /did not let us open/], ['https://ir.example.com/scan.pdf', /no readable text/], ['https://localhost/a.pdf', /cannot be opened from here/]] as const) {
    await box(page).fill(`${url} What about margins?`);
    await box(page).press('Enter');
    await expect(page.getByRole('alert').filter({ hasText: why })).toBeVisible();
    await expect(box(page)).toHaveValue(`${url} What about margins?`);
  }
  await page.getByRole('button', { name: 'Upload the file' }).click();
  await expect(page.getByRole('dialog', { name: 'Add a document' })).toBeVisible();
});

test('the page of a document shows its own words, and what we got wrong can be corrected', async ({ page }) => {
  await start(page, '/documents');
  await link(page).fill('https://ir.example.com/q2-call.pdf');
  await link(page).press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Example Pumps call transcript, period to 30 September 2026' })).toBeVisible();
  await expect(page.getByText('Call transcript · Example Pumps Limited · period to 30 Sep 2026 · dated 21 Oct 2026')).toBeVisible();
  await expect(page.getByText('We expect the operating margin to be in the range of 14% to 15% for the full year.')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Correct the details' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Name', { exact: true }).fill('Pumps, second quarter');
  await form.getByLabel('Kind').selectOption({ label: 'Other document' });
  await form.getByLabel(/Or its name/).fill('Example Pumps and Motors');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Pumps, second quarter' })).toBeVisible();
  await expect(page.getByText(/^Other document · Example Pumps and Motors/)).toBeVisible();
  await page.getByRole('button', { name: 'Delete Pumps, second quarter' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Nothing uploaded yet.')).toBeVisible();
});

test('two calls are asked about together', async ({ page }) => {
  await start(page, '/documents');
  for (const file of ['q1-call.pdf', 'q2-call.pdf']) {
    await link(page).fill(`https://ir.example.com/${file}`);
    await link(page).press('Enter');
    await expect(page.getByRole('heading', { name: 'What is in it' })).toBeVisible();
    await page.goto('/documents', { waitUntil: 'networkidle' });
  }
  for (const quarter of ['30 June 2026', '30 September 2026']) await page.getByRole('checkbox', { name: `Choose Example Pumps call transcript, period to ${quarter}` }).press('Space');
  await accessible(page);
  await page.getByRole('link', { name: 'Ask about these 2 together' }).click();
  await expect(page.getByRole('list', { name: 'What you ask about' }).getByRole('listitem')).toHaveCount(2);
  await page.getByRole('button', { name: 'How has what they say about margins changed?' }).click();
  const chat = page.getByRole('region', { name: 'Chat' });
  await expect(chat.getByRole('heading', { name: /From Example Pumps call transcript, period to 30 June 2026/ })).toBeVisible();
  await expect(chat.getByRole('heading', { name: /From Example Pumps call transcript, period to 30 September 2026/ })).toBeVisible();
});

test('two pasted links are enough: what was said is set against what followed', async ({ page }) => {
  await start(page, '/documents');
  await link(page).fill('https://ir.example.com/q1-call.pdf');
  await link(page).press('Enter');
  await expect(page.getByRole('heading', { name: 'What is in it' })).toBeVisible();
  await expect(page.getByText(/compare what was said/)).toHaveCount(0);
  await page.goto('/ask', { waitUntil: 'networkidle' });
  await box(page).fill('https://ir.example.com/q4-call.pdf');
  await box(page).press('Enter');
  await expect(page.getByText(/^You have two calls of Example Pumps: compare what was said with what followed\.$/)).toBeVisible();
  await page.getByRole('button', { name: 'compare what was said with what followed' }).click();
  const chat = page.getByRole('region', { name: 'Chat' });
  await expect(chat.getByRole('heading', { name: 'Operating margin, period to 31 March 2027: below the range' })).toBeVisible();
  await expect(chat.getByText(/Said: above 15%\. Reported: 14\.4%\./)).toBeVisible();
  await expect(chat.getByText(/without AI/)).toBeVisible();
  const answered = page.url();

  await page.goto('/documents', { waitUntil: 'networkidle' });
  await page.getByRole('main').getByRole('link', { name: 'Example Pumps call transcript, period to 30 June 2026', exact: true }).click();
  await page.getByRole('link', { name: 'compare what was said with what followed' }).click();
  const row = page.getByRole('table').getByRole('row', { name: /^Operating margin/ });
  await expect(row).toContainText('above 15%');
  await expect(row).toContainText('14.4%');
  await expect(row).toContainText('Below the range');
  await expect(row.getByRole('link', { name: /^page 2 of / })).toHaveCount(2);
  await accessible(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // With one of them gone, nothing that rested on it is left in the saved answer.
  await page.goto('/documents', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^Delete Example Pumps call transcript, period to 31 March 2027/ }).click();
  await expect(page.getByRole('dialog')).toContainText('everything that rests on it goes too');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto(answered, { waitUntil: 'networkidle' });
  await expect(chat.getByText('A document used for this answer was deleted. Everything that rested on it has been removed.')).toBeVisible();
  await expect(chat.getByText('Source deleted').first()).toBeVisible();
  await expect(chat.getByText(/below the range|14\.4%/)).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('deleted.png') });
});

test('a report shows what to look at twice, in its own words with pages, and what is new', async ({ page }) => {
  await start(page, '/documents');
  for (const year of ['y25', 'y26']) { await page.goto('/documents', { waitUntil: 'networkidle' }); await link(page).fill(`https://ir.example.com/${year}.pdf`); await link(page).press('Enter'); await expect(page.getByRole('heading', { name: 'What is in it' })).toBeVisible(); }
  await page.getByRole('link', { name: 'See what its own pages say' }).click();
  await expect(page.getByRole('heading', { name: 'What to look at twice', level: 1 })).toBeVisible();
  const found = page.getByRole('region', { name: /^Look at these twice/ }), fraud = found.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Fraud that was reported' }) });
  await expect(fraud).toContainText('There were 2 instances of fraud by employees');
  await expect(fraud).toContainText('The report for the year to Mar 2025 denied it');
  await expect(fraud).not.toContainText('New.');
  await expect(found.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Directors or finance chief who resigned' }) })).toContainText('New. The report for the year to Mar 2025 denied it');
  await expect(fraud.getByRole('link', { name: /^page \d+ of / }).first()).toHaveAttribute('href', /y26\.pdf#page=\d+$/);
  await expect(found.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Claims not in the accounts' }) })).toContainText('Amounts in ₹ million, as the page says.');
  await expect(found.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Tax disputes' }) })).toContainText('The table is on');
  await expect(page.getByRole('region', { name: /^The report denies it, in these words/ })).toContainText('has not defaulted');
  await expect(page.getByRole('region', { name: /^We are not sure of anything/ })).toContainText('That does not mean there is none');
  await expect(page.getByRole('region', { name: 'Our checks on its figures' })).toContainText('Get its figures');
  await accessible(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('says so when it cannot tell whose document it is', async ({ page }) => {
  await start(page, '/documents');
  await link(page).fill('https://ir.example.com/notes.pdf');
  await link(page).press('Enter');
  await expect(page.getByText(/^Whose document is this\? We could not tell for sure\./)).toBeVisible();
  await accessible(page);
});

test('an upload from the chat goes with the question at once', async ({ page }) => {
  await start(page);
  await page.context().setExtraHTTPHeaders({});
  await page.getByRole('button', { name: 'Add a document' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a document' });
  await dialog.getByLabel('Report', { exact: true }).setInputFiles({ name: 'q2fy27-call.pdf', mimeType: 'application/pdf', buffer: Buffer.from(FILES['ir.example.com/q2-call.pdf']) });
  await dialog.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Stop asking about Example Pumps call transcript/ })).toBeVisible();
  await page.getByRole('button', { name: 'What did management say about margins?' }).click();
  await page.getByRole('button', { name: /^All sources/ }).click();
  const href = await page.getByRole('dialog').getByRole('link', { name: /^Open page/ }).first().getAttribute('href');
  expect(href).toMatch(/^\/api\/documents\/[^/]+\/file\?show=1#page=\d$/);
  const file = await page.request.get(href!);
  expect([file.status(), file.headers()['content-disposition'].split(';')[0]]).toEqual([200, 'inline']);
});

test('a company that is not in our list can still be asked about, with its report', async ({ page }) => {
  await start(page);
  await box(page).fill('HDFC Life ka profit');
  await box(page).press('Enter');
  const chat = page.getByRole('region', { name: 'Chat' });
  await expect(chat.getByText(/^We do not have HDFC Life in our list/)).toBeVisible({ timeout: 30_000 });
  await expect(chat.getByText('Have the report of HDFC Life? Paste its link or upload the PDF, and ask about it. Only you see it.')).toBeVisible();
  await accessible(page);
  await chat.getByRole('link', { name: 'Add a report' }).click();
  await expect(page.getByRole('heading', { name: 'Read it from a link' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to your question' }).click();
  await expect(box(page)).toHaveValue('HDFC Life ka profit');
});
