import { defineConfig } from 'prisma/config';

/**
 * Migrations run against the direct (unpooled) URL. A remote database is
 * refused unless ALLOW_REMOTE_MIGRATION=true is set for that one command, so a
 * stray DATABASE_URL in a shell can never migrate production by accident.
 */
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? '';
const needsDatabase = process.argv.some((a) => ['migrate', 'db', 'studio'].includes(a));

function isLocal(value: string): boolean {
  try {
    return ['localhost', '127.0.0.1', '::1', 'postgres'].includes(new URL(value).hostname);
  } catch {
    return false;
  }
}

if (needsDatabase && url && !isLocal(url) && process.env.ALLOW_REMOTE_MIGRATION !== 'true') {
  throw new Error('Refusing to run a database command against a remote host. Set ALLOW_REMOTE_MIGRATION=true to confirm.');
}

export default defineConfig({
  schema: 'prisma/schema',
  migrations: { path: 'prisma/migrations' },
  datasource: { url, shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL },
});
