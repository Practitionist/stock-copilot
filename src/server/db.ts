import 'server-only';
import { PrismaNeon } from '@prisma/adapter-neon';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/generated/prisma/client';
import { env } from './env';

const holder = globalThis as unknown as { __db?: PrismaClient };

function create(): PrismaClient {
  const url = env().DATABASE_URL;
  const local = ['localhost', '127.0.0.1', 'postgres'].includes(new URL(url).hostname);
  // Opening a connection takes several trips to a database that is far away. The default lets one go after ten idle seconds.
  const pool = { connectionString: url, max: 10, idleTimeoutMillis: 60_000 };
  return new PrismaClient({ adapter: local ? new PrismaPg(pool) : new PrismaNeon(pool) });
}
/** There is no in-memory fallback: if the database is down, requests fail with UNAVAILABLE. */
export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_t, prop) {
    const client = (holder.__db ??= create());
    const value = Reflect.get(client, prop, client);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});
export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
