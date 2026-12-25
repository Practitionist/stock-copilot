import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, Socket, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { TLSSocket } from 'node:tls';
import pg from 'pg';
import { appDatabaseUrl, connectionSettings, engineSettings, migrationDatabaseUrl } from './database-url.ts';
import { SUPABASE_CA } from './supabase-ca.ts';

const HOST = 'aws-1-ap-south-1.pooler.supabase.com';
// Made up in the shape Vercel's integration sets. Not one line, so it does not look like a real address with a password.
const login = 'postgres.projectref:secret', neonLogin = 'owner:secret';
const POOLED = `postgres://${login}@${HOST}:6543/postgres?sslmode=require&pgbouncer=true`;
const SESSION = `postgres://${login}@${HOST}:5432/postgres?sslmode=require`;
const DIRECT = `postgres://${login}@db.projectref.supabase.co:5432/postgres?sslmode=require`;
const LOCAL = 'postgresql://u:p@localhost:5432/x';
/** What Vercel's Neon integration sets: neon.com/docs/guides/vercel-managed-integration#environment-variables. In pieces for the same reason. */
const neon = (pooler: '' | '-pooler', query = '?channel_binding=require&sslmode=require') => `postgresql://${neonLogin}@${['ep-cool-name-a1', `${pooler}.c-2.ap-southeast-1.aws.neon`, '.tech'].join('')}/neondb${query}`;
const NEON = {
  DATABASE_URL: neon('-pooler'), DATABASE_URL_UNPOOLED: neon(''), POSTGRES_URL: neon('-pooler'), POSTGRES_URL_NON_POOLING: neon(''),
  POSTGRES_PRISMA_URL: neon('-pooler', '?channel_binding=require&connect_timeout=15&sslmode=require'), POSTGRES_URL_NO_SSL: neon('-pooler', ''),
};

describe('which address is used', () => {
  it('the app takes DATABASE_URL, then what the integration sets. Blank counts as unset', () => {
    assert.equal(appDatabaseUrl({ DATABASE_URL: LOCAL, POSTGRES_PRISMA_URL: POOLED }), LOCAL);
    assert.equal(appDatabaseUrl({ DATABASE_URL: ' ', POSTGRES_PRISMA_URL: POOLED, POSTGRES_URL: SESSION }), POOLED);
    assert.equal(appDatabaseUrl({ POSTGRES_URL: POOLED }), POOLED);
    assert.equal(appDatabaseUrl({}), undefined);
  });
  it('table changes take a session address, and an address set by hand wins', () => {
    assert.equal(migrationDatabaseUrl({ DATABASE_URL: LOCAL, POSTGRES_URL_NON_POOLING: SESSION }), LOCAL);
    assert.equal(migrationDatabaseUrl({ POSTGRES_URL_NON_POOLING: SESSION, POSTGRES_URL: POOLED }), SESSION);
    assert.equal(migrationDatabaseUrl({}), undefined);
  });
  it('an address that is not needed may be nonsense', () => {
    assert.equal(migrationDatabaseUrl({ DATABASE_URL_UNPOOLED: SESSION, POSTGRES_URL: 'nonsense' }), SESSION);
    assert.equal(migrationDatabaseUrl({ POSTGRES_URL_NON_POOLING: DIRECT, POSTGRES_PRISMA_URL: 'nonsense', POSTGRES_URL: POOLED }), SESSION);
  });
  it('a pooled Supabase address becomes its session one', () => assert.equal(migrationDatabaseUrl({ DATABASE_URL: POOLED }), SESSION));
  it('the direct address, which needs IPv6, is replaced by the pooler, or refused without naming it', () => {
    assert.equal(migrationDatabaseUrl({ POSTGRES_URL_NON_POOLING: DIRECT, POSTGRES_PRISMA_URL: POOLED }), SESSION);
    assert.throws(() => migrationDatabaseUrl({ POSTGRES_URL_NON_POOLING: DIRECT }), (e: Error) => /IPv6/.test(e.message) && !/projectref|secret/.test(e.message));
    const other = POOLED.replaceAll('projectref', 'otherproject');
    assert.equal(migrationDatabaseUrl({ DATABASE_URL_UNPOOLED: DIRECT, POSTGRES_PRISMA_URL: other, POSTGRES_URL: POOLED }), SESSION);
    for (const wrong of [other, POOLED.replace('/postgres?', '/another?')]) assert.throws(() => migrationDatabaseUrl({ DATABASE_URL_UNPOOLED: DIRECT, POSTGRES_PRISMA_URL: wrong }), /IPv6/);
    assert.throws(() => migrationDatabaseUrl({ DATABASE_URL: '//secret' }), (e: Error) => /not valid/.test(e.message) && !/secret/.test(String(e.stack)));
  });
});

describe('Neon', () => {
  it('the app takes the pooled address and table changes the direct one, from any of the names it sets', () => {
    assert.equal(appDatabaseUrl(NEON), NEON.DATABASE_URL);
    assert.equal(migrationDatabaseUrl(NEON), NEON.DATABASE_URL_UNPOOLED);
    const { POSTGRES_URL, POSTGRES_URL_NON_POOLING, POSTGRES_PRISMA_URL } = NEON;
    assert.equal(appDatabaseUrl({ POSTGRES_URL, POSTGRES_PRISMA_URL }), POSTGRES_PRISMA_URL);
    assert.equal(migrationDatabaseUrl({ POSTGRES_URL, POSTGRES_URL_NON_POOLING }), NEON.DATABASE_URL_UNPOOLED);
  });
  it('table changes never go through the pooler, whichever setting names it', () => {
    for (const name of ['DATABASE_URL', 'DATABASE_URL_UNPOOLED', 'DIRECT_URL', 'POSTGRES_URL_NON_POOLING']) assert.equal(migrationDatabaseUrl({ [name]: NEON.DATABASE_URL }), NEON.DATABASE_URL_UNPOOLED, name);
  });
  it('is checked against the public certificates, by the app and by the migration engine', () => {
    for (const address of Object.values(NEON)) {
      const { connectionString, ssl } = connectionSettings(address);
      assert.deepEqual(ssl, { rejectUnauthorized: true });
      const client = new pg.Client({ connectionString, ssl }) as pg.Client & { ssl: unknown };
      assert.deepEqual([client.ssl, client.user, client.password, client.database, client.host], [ssl, 'owner', 'secret', 'neondb', new URL(address).hostname]);
      const engine = engineSettings(address), query = new URL(engine.url).searchParams;
      assert.deepEqual([query.get('sslmode'), query.get('sslaccept'), query.get('sslcert'), engine.SSL_CERT_FILE], ['require', 'strict', null, undefined]);
    }
  });
});

describe('Supabase’s certificates', () => {
  it('are its two public roots, unchanged', () => {
    const roots = SUPABASE_CA.map((pem) => new X509Certificate(pem));
    assert.deepEqual(roots.map((c) => [c.ca, c.verify(c.publicKey), c.fingerprint256.slice(0, 23)]), [[true, true, '80:70:25:AD:50:D4:ED:21'], [true, true, '5F:9B:77:95:1A:7A:A1:30']]);
    assert.ok(roots.every((c) => c.subject.includes('CN=Supabase Root 2021 CA') && new Date(c.validTo) > new Date()));
  });
  it('are the only ones accepted for Supabase, whatever the address says about checking', () => {
    for (const mode of ['sslmode=no-verify', 'sslmode=disable', 'sslmode=require&uselibpqcompat=true', 'ssl=0', 'sslrootcert=/etc/hosts', '']) {
      const { connectionString, ssl } = connectionSettings(`postgres://${login}@${HOST}:6543/postgres?${mode}&options=-c%20x%3D1`);
      assert.deepEqual(ssl, { rejectUnauthorized: true, ca: SUPABASE_CA });
      const client = new pg.Client({ connectionString, ssl }) as pg.Client & { ssl: unknown; connectionParameters: { options: string } };
      assert.deepEqual([client.ssl, client.connectionParameters.options, client.password], [ssl, '-c x=1', 'secret'], mode);
    }
    assert.deepEqual(connectionSettings('postgres://u:p@db.example.test/x?sslmode=disable').ssl, { rejectUnauthorized: true });
    assert.deepEqual(connectionSettings(LOCAL), { connectionString: LOCAL });
  });
  it('are given to the migration engine, which otherwise checks nothing', () => {
    const { url, SSL_CERT_FILE } = engineSettings(SESSION);
    const query = new URL(url).searchParams;
    assert.deepEqual([query.get('sslmode'), query.get('sslaccept'), query.get('sslcert')], ['require', 'strict', SSL_CERT_FILE]);
    assert.equal(readFileSync(SSL_CERT_FILE!, 'utf8'), SUPABASE_CA.join(''));
    rmSync(path.dirname(SSL_CERT_FILE!), { recursive: true });
    assert.deepEqual(engineSettings(LOCAL), { url: LOCAL });
    assert.equal(engineSettings('postgres://u:p@db.example.test/x?sslaccept=accept_invalid_certs').url, 'postgres://u:p@db.example.test/x?sslaccept=strict&sslmode=require');
  });
});

/** A real TLS handshake with a server that signs its own certificate, as Supabase does. The server then hangs up. */
describe('connecting', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'database-tls-'));
  const at = (name: string) => path.join(dir, name);
  const openssl = (...args: string[]) => execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' });
  let greeted = 0;
  const server = createServer((socket) => {
    socket.on('error', () => undefined);
    socket.once('data', () => {
      socket.write('S');
      const secure = new TLSSocket(socket, { isServer: true, key: readFileSync(at('server.key')), cert: readFileSync(at('server.pem'), 'utf8') + readFileSync(at('root.pem'), 'utf8') });
      secure.on('error', () => undefined);
      secure.once('data', () => { greeted += 1; secure.destroy(); });
    });
  });
  before(async () => {
    openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'root.key', '-out', 'root.pem', '-days', '2', '-subj', '/CN=Test Root', '-addext', 'keyUsage=critical,keyCertSign');
    openssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'server.key', '-out', 'server.csr', '-subj', '/CN=pooler');
    writeFileSync(at('names'), 'subjectAltName=DNS:*.pooler.supabase.com,IP:127.0.0.2\n');
    openssl('x509', '-req', '-in', 'server.csr', '-CA', 'root.pem', '-CAkey', 'root.key', '-CAcreateserial', '-days', '2', '-extfile', 'names', '-out', 'server.pem');
    await new Promise<void>((done) => server.listen(0, done));
  });
  after(() => { server.close(); rmSync(dir, { recursive: true }); });

  /** pg believes it talks to the named host; the bytes go to the server above. */
  async function attempt(address: string, ca?: string[]): Promise<{ reached: boolean; error: string }> {
    const settings = connectionSettings(address);
    class Here extends Socket { override connect(): this { super.connect((server.address() as AddressInfo).port, '127.0.0.1'); return this; } }
    const before = greeted;
    const client = new pg.Client({ ...settings, ssl: { ...settings.ssl, ...(ca ? { ca } : {}) }, stream: () => new Here(), connectionTimeoutMillis: 5000 });
    client.on('error', () => undefined);
    const error = await client.connect().then(() => '', (e: Error) => e.message);
    return { reached: greeted > before, error };
  }
  it('sends the password only to a server whose certificate we trust, for that name', async () => {
    const root = readFileSync(at('root.pem'), 'utf8');
    assert.equal((await attempt(POOLED, [root])).reached, true);
    assert.deepEqual(await attempt(POOLED), { reached: false, error: 'self-signed certificate in certificate chain' });
    const elsewhere = await attempt(DIRECT, [root]);
    assert.equal(elsewhere.reached, false);
    assert.match(elsewhere.error, /does not match certificate's altnames/);
  });

  /** The real engine, told to look at the server above. 127.0.0.2 is this machine too, but not one of the names that count as local. */
  async function engine(roots?: string): Promise<{ reached: boolean; output: string }> {
    const before = greeted;
    const address = `postgresql://${neonLogin}@127.0.0.2:${(server.address() as AddressInfo).port}/neondb?channel_binding=require&sslmode=require`;
    const output = await new Promise<string>((done) => {
      execFile('npx', ['prisma', 'migrate', 'status'], { env: { ...process.env, DATABASE_URL_UNPOOLED: address, ALLOW_REMOTE_MIGRATION: 'true', SSL_CERT_FILE: roots } }, (_e, out, err) => done(out + err));
    });
    return { reached: greeted > before, output };
  }
  it('the migration engine gives a password only to a server with a public certificate', async () => {
    const [stranger, known] = [await engine(), await engine(at('root.pem'))];
    assert.equal(stranger.reached, false, stranger.output);
    assert.match(stranger.output, /certificate/i);
    assert.equal(known.reached, true, known.output);
  });
});
