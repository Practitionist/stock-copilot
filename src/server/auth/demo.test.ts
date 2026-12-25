import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEMO_ACCOUNTS, isDemoAccount } from './demo.ts';
import { effectiveRole } from './rules.ts';

describe('demo accounts', () => {
  const on = { PREVIEW_URLS: 'https://x.vercel.app', DEMO_PASSWORD: 'something' };
  it('exist only on a preview with a demo password', () => {
    for (const { email } of DEMO_ACCOUNTS) {
      assert.equal(isDemoAccount(email.toUpperCase(), on), true);
      assert.equal(isDemoAccount(email, { DEMO_PASSWORD: 'something' }), false, 'never in production');
      assert.equal(isDemoAccount(email, { PREVIEW_URLS: on.PREVIEW_URLS }), false, 'off without a password');
    }
  });
  it('are these three and no other address', () => {
    for (const email of ['other@demo.test', 'business@demo.test.example.com', 'xbusiness@demo.test', '']) assert.equal(isDemoAccount(email, on), false, email);
    assert.equal(effectiveRole('business_admin', false), 'investor', 'everyone else still needs two-step sign-in');
  });
});
