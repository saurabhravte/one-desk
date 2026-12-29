-- OneDesk: database roles and extensions.
--
-- Runs ONCE, as a superuser, on the target database before any migration:
--   * docker compose mounts this folder at /docker-entrypoint-initdb.d (first start only)
--   * tests and other setups run it with `pnpm --filter @repo/database db:init`
--
-- Roles (ARCHITECTURE §13, SECURITY §10):
--   app_migrator  owns the schema and runs migrations
--   app_user      runtime role for user requests; subject to row-level security
--   app_system    BYPASSRLS; webhooks and jobs before a tenant is known, account deletion
--   app_corsair   Corsair's own pool; may only touch corsair_* tables (grants in migrations)
--
-- The passwords below are for LOCAL DEVELOPMENT ONLY. Production roles are created by
-- your infrastructure with secrets from your secret manager.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_migrator') THEN
    CREATE ROLE app_migrator LOGIN PASSWORD 'app_migrator_dev';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user LOGIN NOBYPASSRLS PASSWORD 'app_user_dev';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_system') THEN
    CREATE ROLE app_system LOGIN BYPASSRLS PASSWORD 'app_system_dev';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_corsair') THEN
    CREATE ROLE app_corsair LOGIN NOBYPASSRLS PASSWORD 'app_corsair_dev';
  END IF;
END
$$;

-- Extensions need a superuser (vector is not a trusted extension).
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
  -- app_migrator creates the `drizzle` migrations schema; app_system creates `pgboss` (pg-boss).
  EXECUTE format('GRANT CONNECT, CREATE, TEMPORARY ON DATABASE %I TO app_migrator', current_database());
  EXECUTE format('GRANT CONNECT, CREATE ON DATABASE %I TO app_system', current_database());
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO app_user, app_corsair', current_database());
END
$$;

-- Hosted Postgres (Neon, Supabase…) runs this as the database owner, not a superuser.
-- Postgres then only hands the schema to a role the owner may act as, so the owner joins
-- app_migrator first. A real superuser (docker, tests) can already, so it is skipped.
DO $$
BEGIN
  IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
    EXECUTE format('GRANT app_migrator TO %I', current_user);
  END IF;
END
$$;

ALTER SCHEMA public OWNER TO app_migrator;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO app_user, app_system, app_corsair;
