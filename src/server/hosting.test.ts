import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { previewDatabaseUrl, withoutAddress } from '../../scripts/preview-database.mjs';
import { buildSteps } from '../../scripts/vercel-build.mjs';
import { withoutDatabase } from '@/lib/database-url';
import { hasAiAccess, resetEnvForTests } from '@/server/env';
import { missingStorage, storageVars } from '@/lib/storage-settings';

const POSTGRES_URL_NON_POOLING = 'postgresql://u.projectref:p%40ss@db.example.test:5432/db?sslmode=require';
const PREVIEW = { VERCEL: '1', VERCEL_ENV: 'preview', POSTGRES_URL_NON_POOLING };

describe('the preview database script', () => {
  it('accepts only a Vercel preview build with a database of its own', () => {
    assert.equal(previewDatabaseUrl(PREVIEW), POSTGRES_URL_NON_POOLING);
    for (const env of [{}, { ...PREVIEW, VERCEL_ENV: 'production' }, { ...PREVIEW, VERCEL_ENV: 'development' }, { ...PREVIEW, VERCEL_ENV: undefined }, { ...PREVIEW, VERCEL: undefined }]) assert.throws(() => previewDatabaseUrl(env), /only runs in a Vercel preview/);
    assert.throws(() => previewDatabaseUrl({ ...PREVIEW, POSTGRES_URL_NON_POOLING: '' }), /address is set for previews/);
  });
  it('stops before touching anything when it is run anywhere else, and prints no address', () => {
    for (const VERCEL_ENV of ['production', '']) {
      const { status, stderr, stdout } = spawnSync(process.execPath, ['scripts/preview-database.mjs'], { env: { PATH: process.env.PATH, NODE_ENV: 'test', VERCEL: '1', VERCEL_ENV, POSTGRES_URL_NON_POOLING }, encoding: 'utf8' });
      assert.equal(status, 1);
      assert.match(stderr, /only runs in a Vercel preview/);
      assert.ok(!`${stdout}${stderr}`.includes('example.test'));
    }
  });
});

it('the build log names neither the server, the project nor the password', () => {
  const text = withoutAddress('schema "public" at "db.example.test:5432", u.projectref, projectref, p@ss, p%40ss: 5 migrations found', POSTGRES_URL_NON_POOLING);
  assert.ok(!/example|projectref|ss[,:]/.test(text), text);
  assert.match(text, /5 migrations found/);
  assert.equal(withoutAddress('password 50%, done', 'postgresql://u:50%@db.example.test/db'), 'password [hidden], done', 'a password that is not URL-encoded');
});

describe('the build on Vercel', () => {
  const config = JSON.parse(readFileSync('vercel.json', 'utf8')) as { regions: string[]; buildCommand: string; schedules: Record<string, { schedule: string; path: string }> };
  it('prepares a database for a preview and never for anything else', () => {
    assert.equal(config.buildCommand, 'node scripts/vercel-build.mjs');
    assert.ok(buildSteps(PREVIEW).flat().includes('scripts/preview-database.mjs'));
    for (const VERCEL_ENV of ['production', 'development', 'staging', undefined]) assert.deepEqual(buildSteps({ ...PREVIEW, VERCEL_ENV }), [['npm', 'run', 'build']]);
  });
  it('leaves the database out only for a preview that was given no address under any name', () => {
    const none = { VERCEL: '1', VERCEL_ENV: 'preview', DATABASE_URL: ' ' };
    assert.deepEqual(buildSteps(none), [['npm', 'run', 'build']]);
    for (const name of ['DATABASE_URL', 'DATABASE_URL_UNPOOLED', 'DIRECT_URL', 'POSTGRES_URL', 'POSTGRES_PRISMA_URL', 'POSTGRES_URL_NON_POOLING']) assert.equal(buildSteps({ ...none, [name]: 'postgresql://u:p@db.example.test/db' }).length, 3, name);
  });
  it('never builds a production site without a database', () => {
    const { status, stderr } = spawnSync(process.execPath, ['scripts/vercel-build.mjs'], { env: { PATH: '', NODE_ENV: 'test', VERCEL: '1', VERCEL_ENV: 'production' }, encoding: 'utf8' });
    assert.equal(status, 1);
    assert.match(stderr, /No database address is set/);
    assert.deepEqual([withoutDatabase({}, false), withoutDatabase({}, true)], [false, true]);
  });
  it('needs only a bucket name beside the storage keys that Vercel’s Neon integration sets', () => {
    const neon = { AWS_ENDPOINT_URL_S3: 'https://files.example.com', AWS_REGION: 'ap-southeast-1', AWS_ACCESS_KEY_ID: 'k', AWS_SECRET_ACCESS_KEY: 's' };
    assert.deepEqual(storageVars({ ...neon, STORAGE_BUCKET: 'reports' }), { STORAGE_ENDPOINT: 'https://files.example.com', STORAGE_REGION: 'ap-southeast-1', STORAGE_BUCKET: 'reports', STORAGE_ACCESS_KEY_ID: 'k', STORAGE_SECRET_ACCESS_KEY: 's' });
    assert.deepEqual([missingStorage({ ...neon, STORAGE_BUCKET: 'reports' }), missingStorage(neon), storageVars(neon)], [[], [], {}], 'without a bucket there is no storage, and that is no mistake');
    // Never one store's key with another's address.
    assert.equal(storageVars({ ...neon, STORAGE_BUCKET: 'reports', STORAGE_ENDPOINT: 'https://other.example.com' }).STORAGE_ACCESS_KEY_ID, undefined);
    assert.equal(missingStorage({ ...neon, AWS_SECRET_ACCESS_KEY: ' ', STORAGE_BUCKET: 'reports' }).length, 4);
  });
  it('stops before any database is touched when only some storage settings are there, and names the missing ones only', () => {
    const some = { STORAGE_ENDPOINT: 'https://files.example.test', STORAGE_BUCKET: 'reports', STORAGE_REGION: ' ', STORAGE_ACCESS_KEY_ID: 'an-id' };
    for (const VERCEL_ENV of ['preview', 'production']) {
      const { status, stdout, stderr } = spawnSync(process.execPath, ['scripts/vercel-build.mjs'], { env: { PATH: '', NODE_ENV: 'test', VERCEL: '1', VERCEL_ENV, ...some }, encoding: 'utf8' });
      assert.equal(status, 1);
      assert.match(stderr, /Missing: STORAGE_REGION, STORAGE_SECRET_ACCESS_KEY\./);
      assert.ok(!/example\.test|reports|an-id/.test(stdout + stderr));
    }
    assert.deepEqual([missingStorage({}), missingStorage({ ...some, STORAGE_REGION: 'r', STORAGE_SECRET_ACCESS_KEY: 's' })], [[], []]);
  });
  it('runs in Singapore, next to the database, with no job more often than the free plan allows', () => {
    assert.deepEqual(config.regions, ['sin1']);
    for (const [name, { schedule, path }] of Object.entries(config.schedules)) {
      assert.equal(path, `/api/cron/${name}`);
      const minute = schedule.split(' ')[0];
      const every = /^\*\/(\d+)$/.exec(minute);
      assert.ok(every ? Number(every[1]) >= 15 : /^\d+$/.test(minute), `${name} runs more than every 15 minutes`);
    }
  });
});

describe('access to AI', () => {
  it('needs a key anywhere but on Vercel, which gives each request its own', () => {
    const before = { ...process.env };
    try {
      for (const name of ['AI_GATEWAY_API_KEY', 'VERCEL_OIDC_TOKEN', 'VERCEL']) delete process.env[name];
      Object.assign(process.env, { DATABASE_URL: 'postgresql://localhost/x', BETTER_AUTH_SECRET: 'x'.repeat(32) });
      resetEnvForTests(); assert.equal(hasAiAccess(), false);
      process.env.VERCEL = '1'; assert.equal(hasAiAccess(), true);
      delete process.env.VERCEL; process.env.AI_GATEWAY_API_KEY = 'k'; resetEnvForTests(); assert.equal(hasAiAccess(), true);
    } finally { for (const name of Object.keys(process.env)) if (!(name in before)) delete process.env[name]; Object.assign(process.env, before); resetEnvForTests(); }
  });
});
