-- Supabase puts a public web API in front of the "public" schema, for the roles anon, authenticated and service_role.
-- We do not use it: the app connects as the owner of the tables. So those roles get nothing, now or later.
-- The roles do not exist on an ordinary Postgres, where this changes only what everyone (PUBLIC) may do.

-- The owner keeps its way in, whoever owns the schema.
GRANT USAGE, CREATE ON SCHEMA public TO CURRENT_USER;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

DO $$
DECLARE item record;
BEGIN
  FOR item IN SELECT quote_ident(rolname) AS name FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') LOOP
    EXECUTE 'REVOKE ALL ON SCHEMA public FROM ' || item.name;
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ' || item.name;
    EXECUTE 'REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ' || item.name;
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM ' || item.name;
    -- Also what later migrations create. This holds for objects made by the role that runs this migration.
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM ' || item.name;
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM ' || item.name;
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM ' || item.name;
  END LOOP;

  -- A second lock: with row security on and no policy, only the owner sees rows. Every later table needs this line too:
  --   ALTER TABLE "new_table" ENABLE ROW LEVEL SECURITY;
  -- tests/integration/public-access.test.ts fails without it.
  FOR item IN SELECT format('%I.%I', n.nspname, c.relname) AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity LOOP
    EXECUTE 'ALTER TABLE ' || item.name || ' ENABLE ROW LEVEL SECURITY';
  END LOOP;
END $$;
