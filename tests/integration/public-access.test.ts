import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import pg from 'pg';

/** What Supabase gives its public web roles on a new project: https://supabase.com/docs/guides/api/securing-your-api */
const SUPABASE_GRANTS = `
  DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
  END $$;
  GRANT USAGE ON SCHEMA public TO PUBLIC, anon, authenticated, service_role;
  GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
  GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
  GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO PUBLIC, anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO PUBLIC;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;`;
const MIGRATION = readFileSync('prisma/migrations/0011_close_public_access/migration.sql', 'utf8');
const LATER = 'CREATE TABLE later (id serial PRIMARY KEY); INSERT INTO later DEFAULT VALUES; CREATE FUNCTION later_function() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$;';
const ROLES = ['anon', 'authenticated', 'service_role'];

const client = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
before(() => client.connect());
after(() => client.end());

/** Everything here is undone, the roles included. */
async function undone(work: () => Promise<void>) { await client.query('BEGIN'); try { await work(); } finally { await client.query('ROLLBACK'); } }
/** The reason Postgres gives for refusing, or null when it works. */
async function refusal(role: string, sql: string): Promise<string | null> {
  await client.query(`SAVEPOINT attempt; SET LOCAL ROLE ${role}`);
  let code: string | null = null;
  try { await client.query(sql); } catch (e) { code = (e as { code: string }).code; }
  await client.query('ROLLBACK TO attempt');
  return code;
}
const tables = async () => (await client.query<{ name: string }>(`SELECT format('%I.%I', schemaname, tablename) AS name FROM pg_tables WHERE schemaname = 'public'`)).rows.map((r) => r.name);

describe('Supabase’s public web roles', () => {
  it('could read everything before the migration, and nothing after it, later tables included', () => undone(async () => {
    await client.query(SUPABASE_GRANTS);
    for (const role of ROLES) assert.equal(await refusal(role, 'SELECT 1 FROM public.better_auth_users'), null, 'the grants are not the ones to close');
    await client.query(MIGRATION);
    await client.query(LATER);
    const names = await tables();
    assert.ok(names.length > 50 && names.includes('public._prisma_migrations') && names.includes('public.later'));
    for (const role of ROLES) {
      for (const name of names) {
        assert.equal(await refusal(role, `SELECT 1 FROM ${name}`), '42501', `${role} reads ${name}`);
        assert.equal(await refusal(role, `DELETE FROM ${name}`), '42501', `${role} changes ${name}`);
      }
      assert.equal(await refusal(role, 'SELECT public.later_function()'), '42501');
      assert.equal(await refusal(role, `SELECT nextval('public.later_id_seq')`), '42501');
      // Each lock on its own: open the door to the schema again, and the objects are still closed.
      await client.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
      const { rows } = await client.query<{ name: string }>(`
        SELECT c.relname AS name FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND has_table_privilege('${role}', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
        UNION ALL SELECT c.relname FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND CASE c.relkind WHEN 'S' THEN has_sequence_privilege('${role}', c.oid, 'USAGE, SELECT, UPDATE') END
        UNION ALL SELECT p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege('${role}', p.oid, 'EXECUTE')`);
      assert.deepEqual(rows, [], role);
    }
  }));

  it('see no rows even if someone grants them a table again', () => undone(async () => {
    await client.query(SUPABASE_GRANTS);
    await client.query(`INSERT INTO instruments (id, symbol, exchange, name, country, currency, updated_at) VALUES ('NSE:PUBLICTEST', 'PUBLICTEST', 'NSE', 'Test', 'IN', 'INR', now())`);
    const count = async () => (await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM instruments WHERE id = 'NSE:PUBLICTEST'`)).rows[0].n;
    assert.equal(await count(), 1, 'the owner still sees it');
    await client.query('SET LOCAL ROLE anon');
    assert.equal(await count(), 0);
  }));

  it('every table has row security on. A new table needs ALTER TABLE ... ENABLE ROW LEVEL SECURITY in its migration', async () => {
    const { rows } = await client.query<{ name: string }>(`SELECT c.relname AS name FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity`);
    assert.deepEqual(rows.map((r) => r.name), []);
  });

  it('the migration runs on an ordinary Postgres, which has no such roles, and can run twice', () => undone(async () => {
    for (const role of ROLES) if ((await client.query('SELECT FROM pg_roles WHERE rolname = $1', [role])).rowCount) return;
    await client.query(MIGRATION);
    await client.query(MIGRATION);
  }));

  it('later migrations leave row security on', () => {
    for (const { name } of readdirSync('prisma/migrations', { withFileTypes: true }).filter((d) => d.isDirectory())) assert.ok(!/(?:DISABLE|NO FORCE) ROW LEVEL SECURITY/i.test(readFileSync(`prisma/migrations/${name}/migration.sql`, 'utf8')), name);
  });
});
