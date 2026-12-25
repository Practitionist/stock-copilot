#!/usr/bin/env node
/**
 * The build command on Vercel (vercel.json). A preview first brings its own database up to date, if it has one. Every other
 * build only builds: production data is changed by a person, on purpose (docs/architecture/operations.md).
 */
import { spawnSync } from 'node:child_process';
import { appDatabaseUrl, withoutDatabase } from '../src/lib/database-url.ts';
import { missingStorage } from '../src/lib/storage-settings.ts';

const PREVIEW_ONLY = [['npx', 'prisma', 'generate'], ['node', 'scripts/preview-database.mjs']];
const isPreview = (env) => env.VERCEL_ENV === 'preview';
export const buildSteps = (env) => [...(isPreview(env) && !withoutDatabase(env, true) ? PREVIEW_ONLY : []), ['npm', 'run', 'build']];

if (process.argv[1]?.endsWith('vercel-build.mjs')) {
  // The site would build and then refuse to start, so it stops here, before a database is touched.
  const missing = missingStorage(process.env);
  if (missing.length) { console.error(`File storage is only half set up. Missing: ${missing.join(', ')}. Add them in Vercel under Settings, Environment Variables, or remove the other STORAGE_ settings. Then deploy again.`); process.exit(1); }
  if (withoutDatabase(process.env, isPreview(process.env))) console.log('No database address is set, so this preview is built without one. Public pages will work; company data and sign-in will not. Connect a database in Vercel and deploy again.');
  else if (!isPreview(process.env) && !appDatabaseUrl(process.env)) { console.error('No database address is set. Only a preview can be built without one. Connect a database in Vercel, then deploy again.'); process.exit(1); }
  for (const [command, ...args] of buildSteps(process.env)) {
    const { status } = spawnSync(command, args, { stdio: 'inherit' });
    if (status !== 0) process.exit(status ?? 1);
  }
}
