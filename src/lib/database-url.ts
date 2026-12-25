import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SUPABASE_CA } from './supabase-ca.ts';

/** Which database address to use, and how to connect to it safely. Nothing here puts an address in a message. */
type Vars = Record<string, string | undefined>;
const first = (vars: Vars, names: string[]) => names.map((name) => vars[name]?.trim()).find(Boolean);

const parse = (address: string): URL => { try { return new URL(address); } catch { throw new Error('The database address is not valid.'); } };
export const isLocalDatabase = (address: string): boolean => ['localhost', '127.0.0.1', '[::1]', 'postgres'].includes(parse(address).hostname);
const isSupabase = ({ hostname }: URL) => /\.supabase\.(?:com|co)$/.test(hostname);
const isSharedPooler = ({ hostname }: URL) => hostname.endsWith('.pooler.supabase.com');
/** The project and database: "db.<project>.supabase.co" on its own server, "<role>.<project>" as the user of the shared pooler. */
const target = (url: URL) => `${/^db\.([^.]+)\.supabase\.co$/.exec(url.hostname)?.[1] ?? decodeURIComponent(url.username).split('.')[1]}${url.pathname}`;

/**
 * True for a preview that was given no address under any name: the site then opens without a database, and says so. The one
 * place that decides it. PREVIEW_URLS is fixed while a preview is built (next.config.ts), so a production site can never say yes.
 */
export const withoutDatabase = (vars: Vars = process.env, preview = Boolean(process.env.PREVIEW_URLS)): boolean =>
  preview && !first(vars, ['DATABASE_URL', 'DATABASE_URL_UNPOOLED', 'DIRECT_URL', 'POSTGRES_PRISMA_URL', 'POSTGRES_URL', 'POSTGRES_URL_NON_POOLING']);
export const NO_DATABASE = 'This test site isn’t connected to its database yet';

/** For the app. DATABASE_URL wins, and is what Vercel's Neon integration sets; the others are the shared addresses its Supabase integration sets. */
export const appDatabaseUrl = (vars: Vars) => first(vars, ['DATABASE_URL', 'POSTGRES_PRISMA_URL', 'POSTGRES_URL']);

/**
 * For changing tables, which needs one connection from start to end. Neon's pooler never gives that; its direct address is
 * the same without "-pooler". Supabase's shared pooler gives it on port 5432, not 6543. Its direct address answers only over IPv6 on the free plan, and Vercel has none, so the pooler replaces it.
 */
export function migrationDatabaseUrl(vars: Vars): string | undefined {
  const address = first(vars, ['DATABASE_URL_UNPOOLED', 'DIRECT_URL', 'DATABASE_URL', 'POSTGRES_URL_NON_POOLING']);
  if (!address) return undefined;
  const chosen = parse(address);
  if (/-pooler\.(?:.+\.)?neon\.tech$/.test(chosen.hostname)) { chosen.hostname = chosen.hostname.replace('-pooler.', '.'); return chosen.toString(); }
  if (!isSupabase(chosen)) return address;
  // Only the same database will do: another project's address may be set as well.
  const others = [vars.POSTGRES_URL_NON_POOLING, vars.POSTGRES_PRISMA_URL, vars.POSTGRES_URL].flatMap((a) => (a && URL.canParse(a.trim()) ? [new URL(a.trim())] : []));
  const session = isSharedPooler(chosen) ? chosen : others.find((url) => isSharedPooler(url) && target(url) === target(chosen));
  if (!session) throw new Error('The address for changing tables is Supabase’s direct one, which works only over IPv6. Use the "Session pooler" address (port 5432) instead.');
  session.port = '5432';
  session.searchParams.delete('pgbouncer');
  return session.toString();
}

/**
 * Settings for node-postgres. Another machine is reached only over TLS with its certificate checked, whatever the address
 * says: pg lets `sslmode` in the address replace these settings, so it is taken out. For Supabase, only its own
 * certificates are accepted.
 */
export function connectionSettings(address: string): { connectionString: string; ssl?: { ca?: string[]; rejectUnauthorized: true } } {
  if (isLocalDatabase(address)) return { connectionString: address };
  const url = parse(address);
  for (const name of [...url.searchParams.keys()]) if (/^(?:ssl|uselibpqcompat$)/i.test(name)) url.searchParams.delete(name);
  return { connectionString: url.toString(), ssl: { rejectUnauthorized: true, ...(isSupabase(url) ? { ca: SUPABASE_CA } : {}) } };
}

/**
 * The same for Prisma's migration engine, which does not check certificates unless told to. It reads one certificate from
 * `sslcert`; on Linux it also reads every one in SSL_CERT_FILE. It still accepts ordinary public
 * certificates as well, unlike the app.
 */
export function engineSettings(address: string, ca = SUPABASE_CA): { url: string; SSL_CERT_FILE?: string } {
  if (isLocalDatabase(address)) return { url: address };
  const url = parse(address);
  url.searchParams.set('sslmode', 'require');
  url.searchParams.set('sslaccept', 'strict');
  if (!isSupabase(url)) return { url: url.toString() };
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'supabase-ca-')), 'ca.crt');
  writeFileSync(file, ca.join(''));
  url.searchParams.set('sslcert', file);
  return { url: url.toString(), SSL_CERT_FILE: file };
}
