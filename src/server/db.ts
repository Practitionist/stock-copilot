import 'server-only';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/generated/prisma/client';
import { connectionSettings, NO_DATABASE, withoutDatabase } from '@/lib/database-url';
import { env } from './env';
import { AppError } from './lib/errors';

const holder = globalThis as unknown as { __db?: PrismaClient };

/**
 * In production this goes through a shared pooler that may give every statement outside a transaction another connection.
 * So nothing may rely on a session: use SET LOCAL and pg_advisory_xact_lock, inside a transaction.
 * Five connections: enough for a page's reads side by side, and small beside what the free plans take (Neon's pooler
 * 10,000, with about 100 working at once; Supabase's 200).
 * Opening one takes several trips, and the default lets it go after ten idle seconds. A minute is still well under the five
 * after which Neon's free database sleeps and cuts what is open, so a copy that wakes with it never uses a dead connection.
 * Waking takes Neon a moment: up to 15 seconds is a slow page, longer is an error.
 */
const create = () => {
  if (withoutDatabase()) throw new AppError('UNAVAILABLE', `${NO_DATABASE}.`);
  return new PrismaClient({ adapter: new PrismaPg({ ...connectionSettings(env().DATABASE_URL), max: 5, idleTimeoutMillis: 60_000, connectionTimeoutMillis: 15_000 }) });
};

/** There is no in-memory fallback: if the database is down, requests fail with UNAVAILABLE. */
export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_t, prop) {
    const client = (holder.__db ??= create());
    const value = Reflect.get(client, prop, client);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});
export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
