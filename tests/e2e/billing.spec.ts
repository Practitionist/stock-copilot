import { expect, test } from '@playwright/test';
import { signUp } from './privacy.support';

/** Neither our server nor the browser reaches Razorpay: the checkout call and its script are both stood in for. */
test('the browser callback never claims that a payment succeeded', async ({ page }) => {
  test.slow();
  await signUp(page);
  await page.route('**/api/billing/checkout', (route) => route.fulfill({ json: { paymentId: 'pay_e2e', keyId: 'rzp_test_e2e', orderId: 'order_e2e', subscriptionId: null, amountMinor: 100, currency: 'INR', testMode: true } }));
  await page.route('https://checkout.razorpay.com/**', (route) => route.fulfill({ contentType: 'application/javascript', body: `window.Razorpay = function (o) { this.open = function () {
    var f = document.createElement('iframe'); f.src = 'https://api.razorpay.com/v1/checkout/public'; f.onload = function () { o.handler(); }; document.body.append(f);
  }; };` }));
  await page.route('https://api.razorpay.com/**', (route) => route.fulfill({ contentType: 'text/html', body: 'stand-in' }));
  const refused: string[] = [];
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) refused.push(m.text()); });
  const thirdParty: string[] = [];
  page.on('request', (r) => { if (r.url().includes('razorpay.com')) thirdParty.push(r.url()); });

  await page.goto('/billing');
  await expect(page.getByRole('heading', { name: 'Your allowance' })).toBeVisible();
  expect(thirdParty, 'the payment script is not loaded until someone presses buy').toHaveLength(0);

  const buy = page.getByRole('button', { name: /^Buy / }).first();
  await expect(buy, 'the server under test needs the placeholder payment keys from playwright.config.ts').toBeVisible();
  await buy.click();
  await expect(page.getByText('Confirming with Razorpay')).toBeVisible();
  expect(refused, 'the checkout script and its window are allowed').toEqual([]);
  await expect(page.getByText('has confirmed the payment')).toHaveCount(0);
});
