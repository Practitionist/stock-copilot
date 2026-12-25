import { defineConfig } from 'prisma/config';
import { engineSettings, isLocalDatabase, migrationDatabaseUrl } from './src/lib/database-url.ts';

/**
 * Migrations use a session connection, not the pooled one. A remote database is refused unless
 * ALLOW_REMOTE_MIGRATION=true is set for that one command, so a stray address in a shell can never migrate
 * production by accident.
 */
const needsDatabase = process.argv.some((a) => ['migrate', 'db', 'studio'].includes(a));
const address = needsDatabase ? migrationDatabaseUrl(process.env) : undefined;

if (address && !isLocalDatabase(address) && process.env.ALLOW_REMOTE_MIGRATION !== 'true') {
  throw new Error('Refusing to run a database command against a remote host. Set ALLOW_REMOTE_MIGRATION=true to confirm.');
}
const { url, SSL_CERT_FILE } = address ? engineSettings(address) : { url: '' };
if (SSL_CERT_FILE) process.env.SSL_CERT_FILE = SSL_CERT_FILE;

export default defineConfig({
  schema: 'prisma/schema',
  migrations: { path: 'prisma/migrations' },
  datasource: { url, shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL },
});
