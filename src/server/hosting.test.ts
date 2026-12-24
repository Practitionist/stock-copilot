import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { previewDatabaseUrl } from '../../scripts/preview-database.mjs';
import { buildSteps } from '../../scripts/vercel-build.mjs';

const DATABASE_URL = 'postgresql://u:p@ep-x-pooler.example.test/db?sslmode=require';
const PREVIEW = { VERCEL: '1', VERCEL_ENV: 'preview', DATABASE_URL };

describe('the preview database script', () => {
  it('accepts only a Vercel preview build with a database of its own', () => {
    assert.equal(previewDatabaseUrl(PREVIEW), 'postgresql://u:p@ep-x.example.test/db?sslmode=require');
    for (const env of [{}, { ...PREVIEW, VERCEL_ENV: 'production' }, { ...PREVIEW, VERCEL_ENV: 'development' }, { ...PREVIEW, VERCEL_ENV: undefined }, { ...PREVIEW, VERCEL: undefined }]) assert.throws(() => previewDatabaseUrl(env), /only runs in a Vercel preview/);
    assert.throws(() => previewDatabaseUrl({ ...PREVIEW, DATABASE_URL: '' }), /not set for previews/);
  });
  it('stops before touching anything when it is run anywhere else, and prints no address', () => {
    for (const VERCEL_ENV of ['production', '']) {
      const { status, stderr, stdout } = spawnSync(process.execPath, ['scripts/preview-database.mjs'], { env: { PATH: process.env.PATH, NODE_ENV: 'test', VERCEL: '1', VERCEL_ENV, DATABASE_URL }, encoding: 'utf8' });
      assert.equal(status, 1);
      assert.match(stderr, /only runs in a Vercel preview/);
      assert.ok(!`${stdout}${stderr}`.includes('example.test'));
    }
  });
});

describe('the build on Vercel', () => {
  const config = JSON.parse(readFileSync('vercel.json', 'utf8')) as { regions: string[]; buildCommand: string; schedules: Record<string, { schedule: string; path: string }> };
  it('prepares a database for a preview and never for anything else', () => {
    assert.equal(config.buildCommand, 'node scripts/vercel-build.mjs');
    assert.ok(buildSteps(PREVIEW).flat().includes('scripts/preview-database.mjs'));
    for (const VERCEL_ENV of ['production', 'development', 'staging', undefined]) assert.deepEqual(buildSteps({ ...PREVIEW, VERCEL_ENV }), [['npm', 'run', 'build']]);
  });
  it('runs in Singapore, with no job more often than the free plan allows', () => {
    assert.deepEqual(config.regions, ['sin1']);
    for (const [name, { schedule, path }] of Object.entries(config.schedules)) {
      assert.equal(path, `/api/cron/${name}`);
      const minute = schedule.split(' ')[0];
      const every = /^\*\/(\d+)$/.exec(minute);
      assert.ok(every ? Number(every[1]) >= 15 : /^\d+$/.test(minute), `${name} runs more than every 15 minutes`);
    }
  });
});
