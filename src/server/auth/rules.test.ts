import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { safeCallbackUrl } from './callback-url.ts';
import { effectiveRole, isCommonPassword, isEmailPath, maySignInVia, parseRole } from './rules.ts';

describe('safeCallbackUrl', () => {
  it('keeps same-origin paths', () => {
    for (const ok of ['/home', '/ask?q=1#a', '/companies/NSE/TCS', '/admin/runs/1']) assert.equal(safeCallbackUrl(ok), ok);
  });
  it('falls back for anything that could leave the site or loop', () => {
    for (const bad of [null, '', 'https://evil.example', '//evil.example', '/\\evil.example', '\\\\evil', 'javascript:alert(1)', '/\t/evil.example', '/x/..//evil.example', '/login?callbackUrl=/x', '/api/privacy/export', 'home']) assert.equal(safeCallbackUrl(bad), '/ask', String(bad));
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

it('refuses the passwords that are tried first, and no others', () => {
  for (const p of ['password123', 'Password@123', 'passw0rd123', 'P@ssw0rd2026', 'password1234', '1234567890', '0987654321', '12345678910', '1111111111', 'qwertyuiop', 'qwerty12345', 'iloveyou123', 'welcome@123', 'Admin@12345', 'india12345', '1q2w3e4r5t', 'abcabcabcabc', 'aaaaaaaaaaaa', 'krishna108108']) assert.ok(isCommonPassword(p), p);
  assert.ok(isCommonPassword('rohan.mehta1', 'rohan.mehta@example.test'));
  for (const p of ['river tractor lamp', 'pw-3f9a1c77d2b04e6a51', 'Password-of-my-aunt-Leela', 'monsoon4coconut', 'tr0ub4dor&3xyz', '9876123450', 'correcthorsebattery', 'stockcopilotdemo-7731']) assert.ok(!isCommonPassword(p, 'someone@example.test'), p);
});
