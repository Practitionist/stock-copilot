import 'server-only';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/generated/prisma/client';
import { connectionSettings } from '@/lib/database-url';
import { env } from './env';

const holder = globalThis as unknown as { __db?: PrismaClient };

/**
 * In production this goes through a shared pooler that may give every statement outside a transaction another connection.
 * So nothing may rely on a session: use SET LOCAL and pg_advisory_xact_lock, inside a transaction.
 * Five connections: enough for a page's reads side by side, and forty running copies fit in the free plan's 200.
 * Opening one takes several trips, and the default lets it go after ten idle seconds.
 */
const create = () => new PrismaClient({ adapter: new PrismaPg({ ...connectionSettings(env().DATABASE_URL), max: 5, idleTimeoutMillis: 60_000, connectionTimeoutMillis: 15_000 }) });

/** There is no in-memory fallback: if the database is down, requests fail with UNAVAILABLE. */
export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_t, prop) {
    const client = (holder.__db ??= create());
    const value = Reflect.get(client, prop, client);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});
export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
