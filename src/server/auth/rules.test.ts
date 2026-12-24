import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { safeCallbackUrl } from './callback-url.ts';
import { effectiveRole, isEmailPath, maySignInVia, parseRole } from './rules.ts';

describe('safeCallbackUrl', () => {
  it('keeps same-origin paths', () => {
    for (const ok of ['/home', '/ask?q=1#a', '/companies/NSE/TCS', '/admin/runs/1']) assert.equal(safeCallbackUrl(ok), ok);
  });
  it('falls back for anything that could leave the site or loop', () => {
    for (const bad of [null, '', 'https://evil.example', '//evil.example', '/\\evil.example', '\\\\evil', 'javascript:alert(1)', '/\t/evil.example', '/x/..//evil.example', '/login?callbackUrl=/x', '/api/privacy/export', 'home']) assert.equal(safeCallbackUrl(bad), '/home', String(bad));
  });
});
describe('roles', () => {
  it('treats unknown roles as investor and staff without two-factor as investor', () => {
    assert.equal(parseRole('admin'), 'investor');
    assert.equal(parseRole('business_admin,staff_engineer'), 'investor');
    assert.equal(effectiveRole('staff_engineer', false), 'investor');
    assert.equal(effectiveRole('staff_engineer', true), 'staff_engineer');
  });
  it('allows Google only for accounts with no second factor', () => {
    const google = '/callback/:id';
    assert.equal(maySignInVia(google, { role: 'investor', twoFactorEnabled: false }), true);
    assert.equal(maySignInVia(google, { role: 'investor', twoFactorEnabled: true }), false);
    assert.equal(maySignInVia('/sign-in/social', { role: 'business_admin', twoFactorEnabled: false }), false);
    assert.equal(maySignInVia('/two-factor/verify-totp', { role: 'business_admin', twoFactorEnabled: true }), true);
  });
  it('knows which auth paths need email', () => {
    assert.ok(isEmailPath('/request-password-reset') && isEmailPath('/reset-password/token') && !isEmailPath('/sign-in/email'));
  });
});
