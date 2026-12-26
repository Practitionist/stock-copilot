import { randomUUID } from 'node:crypto';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { accessible, signUp, signUpStaff } from './privacy.support';

/** The three roles in one run: a guide is written, checked, tried on a real company, judged, used by a customer and seen by the operator. */
test.describe.configure({ mode: 'serial', timeout: 150_000 });
const TITLE = `Cash first ${randomUUID().slice(0, 6)}`;
const QUESTION = `How much profit does it keep from each sale (${randomUUID().slice(0, 6)})?`;
/** The stand-in model uses this title only when a guide is among its instructions. */
const STEERED = 'Returns and margins';
const newPage = async (browser: Browser): Promise<Page> => (await browser.newContext()).newPage();

test('write and judge, choose and ask, look at the result', async ({ browser }) => {
  const owner = await newPage(browser);
  await signUpStaff(owner, 'business_admin');

  // Write a guide.
  await owner.goto('/admin/lenses', { waitUntil: 'networkidle' });
  await owner.getByLabel('Title').fill(TITLE);
  await owner.getByLabel('Short name').fill(`e2e-${randomUUID().slice(0, 8)}`);
  await owner.getByLabel('Description').fill('Looks at what is left after costs before anything else.');
  await owner.getByRole('textbox', { name: 'Guide text' }).fill('Look first at how much of each sale is kept as profit, then at how much of it arrived as cash.');
  await owner.getByRole('button', { name: 'Create draft' }).click();
  await expect(owner.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
  const guideUrl = owner.url();

  // A test question can use it before it is live.
  await owner.goto('/admin/test-questions', { waitUntil: 'networkidle' });
  await owner.getByLabel('Question', { exact: true }).fill(QUESTION);
  await owner.getByRole('combobox', { name: 'Company' }).fill('Apple');
  await owner.getByRole('option', { name: /Apple/ }).first().click();
  await owner.getByLabel('A good answer must cover').fill('The share of sales kept as profit, with its source.');
  await owner.getByRole('combobox', { name: /Guide/ }).selectOption({ label: TITLE });
  await owner.getByRole('button', { name: 'Save question' }).click();
  await expect(owner.getByRole('heading', { level: 1, name: QUESTION })).toBeVisible();
  await owner.getByRole('button', { name: 'Run this question' }).click();
  await expect(owner.getByText(`with the guide ${TITLE}, version 1`)).toBeVisible({ timeout: 60_000 });
  await expect(owner.getByRole('heading', { name: STEERED })).toBeVisible();
  await owner.getByRole('button', { name: /^Source 1:/ }).first().click();
  await expect(owner.getByRole('dialog', { name: 'Source' })).toContainText(/as of/);
  await owner.keyboard.press('Escape');
  const needsWork = owner.getByRole('button', { name: 'Needs work' });
  await needsWork.click(); // not without a reason, which is then asked for
  await expect(owner.getByText(/^Write in a few words what is missing or wrong/)).toBeVisible();
  await expect(owner.getByLabel('Note')).toBeFocused();
  await owner.getByLabel('Note').fill('It does not say how the share changed.');
  await needsWork.click();
  await expect(owner.getByRole('main').getByText('Needs work', { exact: true }).first()).toBeVisible();
  await accessible(owner);

  // The verdict was about the old answer. After a new one it is shown as the one before.
  await owner.getByRole('button', { name: 'Run again' }).click();
  await expect(owner.getByText('Before: Needs work')).toBeVisible({ timeout: 60_000 });
  await expect(owner.getByText('Not judged')).toBeVisible();
  await owner.getByRole('button', { name: 'Good', exact: true }).click();
  await expect(owner.getByRole('button', { name: 'Good', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // All of them again, one after another. This answer waits for a verdict once more.
  await owner.goto('/admin/test-questions', { waitUntil: 'networkidle' });
  await accessible(owner);
  await owner.getByRole('button', { name: 'Run all' }).click();
  await expect(owner.getByText(/^Running 1 of \d+\. Keep this page open\.$/)).toBeVisible();
  const listed = owner.getByRole('listitem').filter({ hasText: QUESTION });
  await expect(listed).toContainText('Not judged', { timeout: 60_000 });
  await expect(listed).toContainText('Before: Good');
  await listed.getByRole('link').click();
  await owner.getByRole('button', { name: 'Good', exact: true }).click();
  await expect(owner.getByRole('button', { name: 'Good', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // Make the guide live.
  await owner.goto(guideUrl, { waitUntil: 'networkidle' });
  await owner.getByRole('button', { name: 'Check this version' }).click();
  // What was asked and answered in the check can be read.
  const checked = owner.getByRole('listitem').filter({ hasText: 'How healthy is this business?' });
  await checked.getByText('How healthy is this business?').click();
  await expect(checked.getByText(/Asked about Example Industries/)).toBeVisible();
  await accessible(owner);
  await owner.getByLabel('Reason').fill('The test question passed');
  await owner.getByRole('button', { name: 'Make this version live' }).click();
  await expect(owner.getByText('Version 1 is live.')).toBeVisible();

  // A customer chooses it.
  const customer = await newPage(browser);
  await signUp(customer);
  await customer.goto('/ask?company=NASDAQ:AAPL', { waitUntil: 'networkidle' });
  await customer.getByRole('button', { name: 'Choose a guide' }).click();
  await customer.getByRole('menuitemradio', { name: new RegExp(TITLE) }).click();
  await expect(customer.getByText(`Guide: ${TITLE}`)).toBeVisible();
  await accessible(customer);
  const box = customer.getByRole('textbox', { name: 'Your question' });
  await box.fill('How much profit does Apple keep?');
  await box.press('Enter');
  await expect(customer.getByRole('heading', { name: STEERED })).toBeVisible({ timeout: 60_000 });
  await customer.reload();
  await expect(customer.getByText(`Guide: ${TITLE}`)).toBeVisible(); // kept with the question; the box starts without one again
  await expect(customer.getByRole('button', { name: 'Choose a guide' })).toBeVisible();

  // The guide goes offline while the page is open: the question is kept and can go without it.
  await customer.getByRole('button', { name: 'Choose a guide' }).click();
  await customer.getByRole('menuitemradio', { name: new RegExp(TITLE) }).click();
  await owner.reload({ waitUntil: 'networkidle' });
  await owner.getByLabel('Reason').fill('Taken offline by the end to end test');
  await owner.getByRole('button', { name: 'Take it offline' }).click();
  await expect(owner.getByText('Customers cannot choose this guide yet.')).toBeVisible();
  await box.fill('And how much did it keep last year?');
  await box.press('Enter');
  await expect(customer.getByText(/That guide is no longer available, so your question was not answered/)).toBeVisible();
  await expect(customer.getByRole('button', { name: /Stop using the guide/ })).toHaveCount(0);
  await customer.getByRole('button', { name: 'Ask without the guide' }).click();
  await expect(customer.getByRole('heading', { name: 'Growth and profit' })).toBeVisible({ timeout: 60_000 });
  await expect(customer.getByRole('heading', { name: 'And how much did it keep last year?' })).toHaveCount(1);

  // The operator sees the verdict and opens the run, but no customer's question.
  const operator = await newPage(browser);
  await signUpStaff(operator, 'staff_engineer');
  await operator.goto('/admin/test-questions');
  await expect(operator).toHaveURL(/\/admin\/system$/);
  await operator.getByRole('link', { name: 'Test results' }).click();
  await operator.getByRole('link', { name: /^Good \(/ }).click();
  const row = operator.getByRole('listitem').filter({ hasText: QUESTION });
  await expect(row).toContainText('Before: Good');
  await expect(operator.getByRole('main')).not.toContainText('How much profit does Apple keep?');
  await accessible(operator);
  await row.getByRole('link', { name: 'Open the AI run' }).click();
  await expect(operator.getByRole('heading', { level: 1, name: 'Run: quick answer' })).toBeVisible();
  await expect(operator.getByRole('main')).not.toContainText(QUESTION);
  await expect(operator.getByRole('main')).toContainText('quick.agent');
  await owner.goto('/admin/test-results');
  await expect(owner).toHaveURL(/\/admin$/);
});

test('a plan gets the room while there is no board, also with larger text', async ({ page }) => {
  await signUp(page);
  await page.setViewportSize({ width: 1366, height: 768 });
  const message = { type: 'plan', planId: 'p', status: 'WAITING', expiresAt: new Date(Date.now() + 3_600_000).toISOString(), plan: { steps: ['Look up the reported figures for the last few years', 'Check the accounts for warning signs', 'See what moved most'], companies: [], sections: ['tiles'] } };
  await page.route('**/api/copilot', (route) => route.fulfill({ contentType: 'text/event-stream', body: [{ type: 'started', runId: 'r', conversationId: 'c' }, { type: 'plan', runId: 'r', message }, { type: 'done', runId: 'r', message }].map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') }));
  await page.goto('/ask', { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'html { font-size: 125% }' });
  await page.getByText('Full report', { exact: true }).click();
  const box = page.getByRole('textbox', { name: 'Your question' });
  await box.fill('Write a report on Apple');
  await box.press('Enter');
  await expect(page.getByRole('region', { name: 'Plan for your report' })).toBeVisible();
  const width = async (id: string) => (await page.locator(id).boundingBox())!.width;
  expect(await width('#side-chat')).toBeGreaterThan(1.5 * await width('#side-board'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('a question asked before AI was switched on can be asked again', async ({ page }) => {
  await signUp(page);
  await page.request.post('/api/privacy/consents', { data: { purpose: 'AI_PROCESSING', granted: false } });
  await page.goto('/ask', { waitUntil: 'networkidle' });
  await page.getByRole('textbox', { name: 'Your question' }).fill('What was the net margin of Infosys?');
  await page.getByRole('textbox', { name: 'Your question' }).press('Enter');
  await expect(page.getByText(/^You have not agreed to AI processing/).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Ask it again' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Turn on AI answers' }).click();
  await expect(page.getByText('AI answers were off when you asked this. They are on now.')).toBeVisible();
  await page.getByRole('button', { name: 'Ask it again' }).click();
  await expect(page.getByRole('heading', { name: 'You asked: What was the net margin of Infosys?' })).toHaveCount(2);
});
