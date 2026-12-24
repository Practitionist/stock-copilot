import assert from 'node:assert/strict';
import { it } from 'node:test';
import { previewUrls, siteUrls } from './site-url.ts';

const PREVIEW = { VERCEL_ENV: 'preview', VERCEL_BRANCH_URL: 'app-git-fix.vercel.app', VERCEL_URL: 'app-abc123.vercel.app', VERCEL_PROJECT_PRODUCTION_URL: 'app.vercel.app', NEXT_PUBLIC_APP_URL: 'https://app.example' };
const both = ['https://app-git-fix.vercel.app', 'https://app-abc123.vercel.app'];

it('a preview answers at its branch address and its own, and never at the production one', () => {
  assert.deepEqual(previewUrls(PREVIEW), both);
  assert.deepEqual(siteUrls(both.join(' '), PREVIEW), both);
  assert.deepEqual(previewUrls({ ...PREVIEW, VERCEL_BRANCH_URL: '' }), [both[1]]);
  assert.throws(() => previewUrls({ VERCEL_ENV: 'preview', VERCEL_PROJECT_PRODUCTION_URL: 'app.vercel.app' }), /does not know its own address/);
});
it('production has one address, and the address of a single build is not trusted there', () => {
  const production = { ...PREVIEW, VERCEL_ENV: 'production' };
  assert.deepEqual(previewUrls(production), []);
  assert.deepEqual(siteUrls('', production), ['https://app.example']);
  assert.deepEqual(siteUrls('', { ...production, NEXT_PUBLIC_APP_URL: ' ' }), ['https://app.vercel.app']);
  assert.deepEqual(siteUrls('', {}), ['http://localhost:3000']);
});
