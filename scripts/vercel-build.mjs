#!/usr/bin/env node
/**
 * The build command on Vercel (vercel.json). A preview first brings its own database up to date. Every other build only
 * builds: production data is changed by a person, on purpose (docs/architecture/operations.md).
 */
import { spawnSync } from 'node:child_process';

const PREVIEW_ONLY = [['npx', 'prisma', 'generate'], ['node', 'scripts/preview-database.mjs']];
export const buildSteps = (env) => [...(env.VERCEL_ENV === 'preview' ? PREVIEW_ONLY : []), ['npm', 'run', 'build']];

if (process.argv[1]?.endsWith('vercel-build.mjs')) {
  for (const [command, ...args] of buildSteps(process.env)) {
    const { status } = spawnSync(command, args, { stdio: 'inherit' });
    if (status !== 0) process.exit(status ?? 1);
  }
}
