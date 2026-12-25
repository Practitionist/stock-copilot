import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${port}`;
/** A second server whose AI is a stand-in, for the journeys that need an answer written by AI. */
const aiPort = port + 1;
const aiURL = `http://localhost:${aiPort}`;
const WITH_AI = /guides\.spec\.ts/;

const TEST_CHECKOUT = { SEBI_RA_REGISTRATION: 'TEST-NOT-A-REGISTRATION', RAZORPAY_KEY_ID: 'rzp_test_placeholder', RAZORPAY_SECRET: 'placeholder-not-a-secret', RAZORPAY_WEBHOOK_SECRET: 'placeholder-not-a-secret' };

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  expect: { timeout: 10_000 }, // the first visit to a page compiles it when running against `next dev`
  fullyParallel: true,
  workers: 3,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: { baseURL },
  projects: [
    { name: 'desktop', testIgnore: WITH_AI, use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', testIgnore: WITH_AI, use: { ...devices['Pixel 7'] } },
    { name: 'with-ai', testMatch: WITH_AI, use: { ...devices['Desktop Chrome'], baseURL: aiURL } },
  ],
  // A production build sells nothing without a registration and payment keys. These placeholders open the test checkout;
  // they are not real, and the billing spec answers every payment request itself.
  webServer: [
    { command: `npx next start -p ${port}`, url: baseURL, reuseExistingServer: !process.env.CI, timeout: 60_000, env: { DEV_PAGES: 'on', NEXT_PUBLIC_APP_URL: baseURL, ...TEST_CHECKOUT } },
    { command: `npx next start -p ${aiPort}`, url: aiURL, reuseExistingServer: !process.env.CI, timeout: 60_000, env: { NEXT_PUBLIC_APP_URL: aiURL, NODE_OPTIONS: '--import ./tests/e2e/fake-gateway.mjs', AI_GATEWAY_API_KEY: 'placeholder-not-a-key', AI_DAILY_BUDGET_USD: '1000' } },
  ],
});
