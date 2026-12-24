#!/usr/bin/env node
/**
 * Brings a preview's database up to date, then loads the company list, recorded company data and made-up prices.
 * Runs only inside a Vercel preview build. Safe to repeat. Prints no addresses or credentials.
 * A database that holds tables but no migration history is refused by Prisma itself.
 */
import { spawnSync } from 'node:child_process';

/** The direct address of a preview's database, or an error. Migrations need a session, which Neon's pooler does not give. */
export function previewDatabaseUrl(env) {
  if (env.VERCEL !== '1' || env.VERCEL_ENV !== 'preview') throw new Error('This script only runs in a Vercel preview build.');
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL is not set for previews.');
  const url = new URL(env.DATABASE_URL);
  url.hostname = url.hostname.replace('-pooler.', '.');
  return url.toString();
}

function run(command, args, extra) {
  const { status } = spawnSync(command, args, { stdio: 'inherit', env: { ...process.env, ...extra } });
  if (status !== 0) throw new Error(`${args.slice(0, 3).join(' ')} failed`);
}

function main() {
  const url = previewDatabaseUrl(process.env);
  run('npx', ['prisma', 'migrate', 'deploy'], { DATABASE_URL_UNPOOLED: url, ALLOW_REMOTE_MIGRATION: 'true' });
  run('npm', ['run', 'db:seed', '--', '--recorded'], { PREVIEW_SEED: 'true', DATABASE_URL: url, NODE_ENV: 'development', BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET || 'unused-by-the-seed-script-but-required' });
}

if (process.argv[1]?.endsWith('preview-database.mjs')) {
  try { main(); } catch (error) { console.error(`Preview database was not prepared: ${error.message}`); process.exit(1); }
}
