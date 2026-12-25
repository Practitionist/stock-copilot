import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { contentSecurityPolicy } from './csp.ts';

const rules = (policy: string) => new Map(policy.split('; ').map((r) => { const [name, ...values] = r.split(' '); return [name, values] as const; }));
const live = rules(contentSecurityPolicy({ nonce: 'abc', development: false, https: true, sentryDsn: 'https://key@o1.ingest.example.io/2' }));

describe('content security policy', () => {
  it('runs only scripts with this request’s nonce, and never eval, in production', () => {
    const scripts = live.get('script-src')!;
    assert.ok(scripts.includes("'nonce-abc'") && scripts.includes("'strict-dynamic'"));
    assert.ok(!scripts.some((s) => /unsafe|\*|^https:$|data:|blob:/.test(s)), scripts.join(' '));
    assert.ok(rules(contentSecurityPolicy({ nonce: 'abc', development: true, https: false })).get('script-src')!.includes("'unsafe-eval'"));
  });
  it('closes what the site never uses', () => {
    for (const [name, value] of [['object-src', "'none'"], ['base-uri', "'self'"], ['form-action', "'self'"], ['frame-ancestors', "'none'"], ['default-src', "'self'"]]) assert.deepEqual(live.get(name), [value]);
    assert.ok(live.has('upgrade-insecure-requests'));
  });
  it('sends errors only to the configured address, without its key', () => {
    assert.ok(live.get('connect-src')!.includes('https://o1.ingest.example.io'));
    assert.ok(!contentSecurityPolicy({ nonce: 'a', development: false, https: true, sentryDsn: 'not a url' }).includes('sentry'));
  });
  it('lets files go to our own file store and no other, and only when there is one', () => {
    const plain = live.get('connect-src')!;
    const withStorage = rules(contentSecurityPolicy({ nonce: 'abc', development: false, https: true, sentryDsn: 'https://key@o1.ingest.example.io/2', storageUrl: 'https://project.example.co/storage/v1/s3' })).get('connect-src')!;
    assert.deepEqual(withStorage.filter((v) => !plain.includes(v)), ['https://project.example.co']);
    assert.ok(!plain.some((v) => /neon|supabase|\*/.test(v)), plain.join(' '));
  });
});
