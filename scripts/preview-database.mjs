#!/usr/bin/env node
/**
 * Brings a preview's database up to date, then loads the company list, recorded company data and made-up prices, and
 * makes the file bucket and demo accounts (scripts/preview-demo.ts).
 * Runs only inside a Vercel preview build. Safe to repeat. Prints no addresses or credentials.
 * A database that holds tables but no migration history is refused by Prisma itself.
 */
import { spawnSync } from 'node:child_process';
import { migrationDatabaseUrl } from '../src/lib/database-url.ts';

/** The session address of a preview's database, or an error. */
export function previewDatabaseUrl(env) {
  if (env.VERCEL !== '1' || env.VERCEL_ENV !== 'preview') throw new Error('This script only runs in a Vercel preview build.');
  const url = migrationDatabaseUrl(env);
  if (!url) throw new Error('No database address is set for previews.');
  return url;
}

/** Prisma names the server it talks to. The build log should not. */
export function withoutAddress(text, address) {
  const { host, hostname, username, password } = new URL(address);
  let plain = password;
  try { plain = decodeURIComponent(password); } catch { /* A password with a bare "%" is used as it stands. */ }
  const parts = [address, host, hostname, password, plain, ...(username.includes('.') ? [username, username.split('.')[1]] : [])];
  return parts.filter(Boolean).reduce((t, part) => t.replaceAll(part, '[hidden]'), text);
}

function run(command, args, url, extra) {
  const { status, stdout, stderr } = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...extra } });
  console.log(withoutAddress(`${stdout ?? ''}${stderr ?? ''}`, url));
  if (status !== 0) throw new Error(`${args.slice(0, 3).join(' ')} failed`);
}

function main() {
  const url = previewDatabaseUrl(process.env);
  run('npx', ['prisma', 'migrate', 'deploy'], url, { DATABASE_URL_UNPOOLED: url, ALLOW_REMOTE_MIGRATION: 'true' });
  const app = { DATABASE_URL: url, NODE_ENV: 'development', BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET || 'unused-by-the-seed-script-but-required' };
  run('npm', ['run', 'db:seed', '--', '--recorded'], url, { PREVIEW_SEED: 'true', ...app });
  run('node', ['--conditions=react-server', '--import', 'tsx', 'scripts/preview-demo.ts'], url, app);
}

if (process.argv[1]?.endsWith('preview-database.mjs')) {
  try { main(); } catch (error) { console.error(`Preview database was not prepared: ${error.message}`); process.exit(1); }
}
