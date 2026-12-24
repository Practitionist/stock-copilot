/*
 * Shared by the screener, portfolio, billing, admin and privacy specs. Needs the app running against a
 * migrated and seeded local database, and DATABASE_URL pointing at that same database.
 */
import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export interface Person { email: string; password: string; name: string }

export const newPerson = (label: string): Person => ({ email: `${label}-${randomBytes(5).toString('hex')}@e2e.test`, password: `pw-${randomBytes(9).toString('hex')}`, name: `E2E ${label}` });

/** Same-origin call from inside the page, with the page's own cookies. Waits out the sign-up rate limit. */
export async function post<T = unknown>(page: Page, path: string, body: unknown): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const result = await page.evaluate(async ([url, payload]) => {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: payload });
      return { status: res.status, text: await res.text() };
    }, [path, JSON.stringify(body)] as const);
    if (result.status === 429 && attempt < 20) { await page.waitForTimeout(3000); continue; }
    expect(result.status, `${path}: ${result.text.slice(0, 200)}`).toBeLessThan(300);
    return JSON.parse(result.text) as T;
  }
}

/** Gives each person their own address, as real ones have. New accounts are limited per network, and all tests share one machine. */
export const ownAddress = (page: Page) => page.context().setExtraHTTPHeaders({ 'x-forwarded-for': `10.${[...randomBytes(3)].join('.')}` });

/** Real sign-up, then onboarding through its API (the onboarding screens have their own tests). */
export async function signUp(page: Page, label = 'investor'): Promise<Person> {
  const person = newPerson(label);
  await ownAddress(page);
  await page.goto('/signup');
  await post(page, '/api/auth/sign-up/email', { name: person.name, email: person.email, password: person.password });
  await post(page, '/api/account/onboarding', { market: 'US', explainLevel: 'PLAIN', acceptTerms: true, aiProcessing: true, emailUpdates: false });
  return person;
}

export function setRole(email: string, role: 'investor' | 'business_admin' | 'staff_engineer') {
  execFileSync('node', ['scripts/manage-user.mjs', 'set-role', email, role], { env: process.env, stdio: 'pipe' });
}

export function totp(uri: string, at = Date.now()): string {
  const secret = new URL(uri).searchParams.get('secret') ?? '';
  const bits = [...secret.replace(/=+$/, '')].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const digest = createHmac('sha1', key).update(counter).digest();
  const offset = digest[digest.length - 1] & 0xf;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** A staff account the way a real one is made: sign up, be given the role, sign in again, turn on two-factor. */
export async function signUpStaff(page: Page, role: 'business_admin' | 'staff_engineer'): Promise<Person> {
  const person = await signUp(page, role);
  setRole(person.email, role);
  await page.context().clearCookies();
  await post(page, '/api/auth/sign-in/email', { email: person.email, password: person.password });
  const { totpURI } = await post<{ totpURI: string }>(page, '/api/auth/two-factor/enable', { password: person.password });
  await post(page, '/api/auth/two-factor/verify-totp', { code: totp(totpURI) });
  return person;
}

/** Waits until nothing moves. Text that is still fading in has too little contrast for a moment. An animation tied to scrolling never ends by itself. */
export const still = (page: Page) => page.evaluate(async () => {
  const moving = () => document.getAnimations().filter((a) => a.timeline === document.timeline && a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity);
  // Part of a page can arrive, and start to move, while we wait for the rest.
  for (let quiet = 0; quiet < 3;) {
    const now = moving();
    quiet = now.length ? 0 : quiet + 1;
    await Promise.all([...now.map((a) => a.finished.catch(() => undefined)), new Promise((r) => setTimeout(r, 50))]);
  }
});

// The axe package resolves its own copy of Playwright's types.
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];
export const accessible = async (page: Page) => {
  // The title of the next page comes in a moment after its content.
  await expect(page).toHaveTitle(/./);
  await still(page);
  expect((await new AxeBuilder({ page: page as unknown as AxePage }).analyze()).violations).toEqual([]);
};
