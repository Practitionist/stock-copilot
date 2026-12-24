/**
 * Times the main actions against a slowed-down database and counts the trips each one makes.
 *
 *   node scripts/dev/slow-db.mjs &                                    220 ms per trip, on port 55432
 *   DATABASE_URL=postgresql://...@localhost:55432/<db> next start     a production build, on E2E_PORT
 *   E2E_PORT=3152 node scripts/dev/measure-latency.mjs [name ...]
 *
 * Trips include whatever the page fetches in the background until it is quiet. Seconds are what a person waits.
 */
import { randomBytes } from 'node:crypto';
import { chromium } from '@playwright/test';

const base = `http://localhost:${process.env.E2E_PORT ?? 3100}`;
const control = `http://127.0.0.1:${process.env.SLOW_DB_CONTROL ?? 55433}`;
const verbose = process.env.VERBOSE === '1';
const only = process.argv.slice(2);
const ask = async (path) => (await fetch(control + path)).json();

const browser = await chromium.launch();
const context = await browser.newContext({ baseURL: base });
const page = await context.newPage();
const person = { email: `slow-${randomBytes(5).toString('hex')}@e2e.test`, password: `pw-${randomBytes(9).toString('hex')}` };
const rows = [];

async function measure(name, work) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await ask('/reset');
  const start = performance.now();
  // A step that fails is part of the answer: distance alone makes some transactions run out of time.
  const failed = await work().then(() => false, (e) => { console.error(`${name}: ${e.message.split('\n')[0]}`); return true; });
  const seconds = (performance.now() - start) / 1000;
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(600);
  const { trips, connections, statements } = await ask('/stats');
  if (only.length === 0 || only.some((o) => name.includes(o))) rows.push({ name, trips, 'new connections': connections, seconds: failed ? 'failed' : Number(seconds.toFixed(2)) });
  if (verbose && (only.length === 0 || only.some((o) => name.includes(o)))) for (const s of statements) console.log(`  ${name}: ${s.slice(0, 160)}`);
}
/** The document alone, start to finish: what the server had to do for the page. */
const open = async (path) => {
  let first = 0;
  await measure(`page ${path}`, async () => { const start = performance.now(); const r = await page.goto(path, { waitUntil: 'commit' }); first = (performance.now() - start) / 1000; await r.finished(); });
  const row = rows.find((x) => x.name === `page ${path}` && x['first byte'] === undefined);
  if (row) row['first byte'] = Number(first.toFixed(2));
};
const heading = (name) => page.getByRole('heading', { name }).first().waitFor({ timeout: 60_000 });

try {
await ask('/delay?ms=0');
for (const path of ['/', '/login', '/signup', '/companies/NASDAQ/AAPL', '/api/health']) await page.goto(path);
await ask('/delay?ms=220');

await page.goto('/signup', { waitUntil: 'networkidle' });
await page.getByLabel('Your name').fill('Slow Person');
await page.getByLabel('Email').fill(person.email);
await page.getByLabel('Password').fill(person.password);
await page.getByRole('checkbox', { name: /I accept/ }).check();
await measure('sign up, until the welcome page', async () => { await page.getByRole('button', { name: 'Create account' }).click(); await heading('Before you start'); });
await page.waitForLoadState('networkidle');
await page.getByRole('checkbox', { name: /I understand/ }).check();
await page.getByRole('checkbox', { name: /AI/ }).check();
await measure('onboarding, first step', async () => { await page.getByRole('button', { name: 'Continue' }).click(); await heading('Make it fit you'); });
await measure('onboarding, save', async () => { await page.getByRole('button', { name: 'Continue' }).click(); await heading('Add a company'); });
await open('/home');
await open('/theses');
await open('/screener');
await open('/inbox');
await open('/settings');
await open('/ask');
await open('/ask?company=NASDAQ:AAPL');
await open('/companies/NASDAQ/AAPL');
await open('/watchlists');
await open('/settings/privacy');
await open('/billing');
await measure('save a thesis', async () => {
  const status = await page.evaluate(async () => (await fetch('/api/theses', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instrumentId: 'NASDAQ:AAPL', title: 'Why I own it', summary: 'Good margins', claims: [{ kind: 'METRIC', text: 'Net margin stays above 20%', metricKey: 'net_margin', operator: 'GTE', threshold: 20, periodType: 'ANNUAL' }] }) })).status);
  if (status !== 201) throw new Error(`thesis: ${status}`);
});
await open('/home');
await page.goto('/portfolio', { waitUntil: 'networkidle' });
const symbols = 'AAPL,MSFT,TCS,INFY,TITAN,RELIANCE,HDFCBANK,ICICIBANK,SBIN,ITC,LT,WIPRO,HCLTECH,MARUTI,NESTLEIND,ASIANPAINT,BAJFINANCE,AXISBANK,KOTAKBANK,SUNPHARMA,NVDA,GOOGL,AMZN,META,TSLA,JPM,KO,PEP,WMT,DIS'.split(',');
const csv = ['symbol,quantity,average price', ...symbols.map((s, i) => `${s},${i + 1},${100 + i}`)].join('\n');
await page.getByLabel('Or paste the rows here').fill(csv);
await measure('check a CSV of 30 rows', async () => { await page.getByRole('button', { name: 'Check the file' }).click(); await page.getByText(/lines? will be/).first().waitFor({ timeout: 60_000 }); });
await measure('import it', async () => { await page.getByRole('button', { name: /^Import \d+/ }).click(); await page.getByRole('table', { name: 'Holdings' }).waitFor({ timeout: 30_000 }); });
await open('/portfolio');
await context.clearCookies();
await page.goto('/login', { waitUntil: 'networkidle' });
await page.getByLabel('Email').fill(person.email);
await page.getByLabel('Password').fill(person.password);
await measure('sign in, until home', async () => { await page.getByRole('button', { name: 'Sign in' }).click(); await page.waitForURL('**/home', { timeout: 60_000 }); await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 60_000 }); });
await page.goto('/settings/privacy', { waitUntil: 'networkidle' });
await page.getByLabel('Type DELETE MY ACCOUNT to confirm').fill('DELETE MY ACCOUNT');
await page.getByLabel('Your password').fill(person.password);
await measure('delete the account', async () => { await page.getByRole('button', { name: 'Delete my account' }).click(); await heading('Your account is deleted'); });
} catch (error) {
  await page.screenshot({ path: process.env.SHOT ?? 'measure-latency-failed.png', fullPage: true }).catch(() => {});
  console.error(error);
  process.exitCode = 1;
}
console.table(rows);
await browser.close();
