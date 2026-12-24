import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { resetEnvForTests } from './env';
import { policy, visibleLicences } from './policy';

const original = { ...process.env };
function withEnv(values: Record<string, string>) {
  for (const key of ['SEBI_RA_REGISTRATION', 'NODE_ENV']) delete (process.env as Record<string, string | undefined>)[key];
  Object.assign(process.env, { DATABASE_URL: 'postgresql://x@localhost/x', BETTER_AUTH_SECRET: 'x'.repeat(32) }, values);
  resetEnvForTests();
}
afterEach(() => { for (const key of Object.keys(process.env)) if (!(key in original)) delete process.env[key]; Object.assign(process.env, original); resetEnvForTests(); });

describe('regulatory switch', () => {
  it('sells nothing and publishes no model portfolio in production without a registration', () => {
    withEnv({ NODE_ENV: 'production' });
    const p = policy();
    assert.deepEqual([p.registered, p.canSellPlans, p.canChargeForDeepMemo, p.canPublishModelPortfolios], [false, false, false, false]);
  });
  it('a blank registration number counts as none', () => {
    withEnv({ NODE_ENV: 'production', SEBI_RA_REGISTRATION: '  ' });
    assert.equal(policy().canSellPlans, false);
  });
  it('a registration opens paid features but never recommendations', () => {
    withEnv({ NODE_ENV: 'production', SEBI_RA_REGISTRATION: 'INH000000000' });
    const p = policy();
    assert.deepEqual([p.canSellPlans, p.canChargeForDeepMemo, p.canPublishModelPortfolios, p.canGiveRecommendations], [true, true, true, false]);
  });
  it('production never shows unlicensed or test data', () => {
    withEnv({ NODE_ENV: 'production' });
    assert.deepEqual(visibleLicences(), ['PUBLIC', 'COMMERCIAL']);
  });
  it('never counts a person’s own upload as something to share, in any mode', () => {
    for (const NODE_ENV of ['production', 'development', 'test']) { withEnv({ NODE_ENV }); assert.ok(!visibleLicences().includes('USER'), NODE_ENV); }
  });
});
