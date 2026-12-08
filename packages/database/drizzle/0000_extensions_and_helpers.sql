-- Extensions are created by init/01-roles-and-extensions.sql (needs a superuser).
-- These statements are no-ops once they exist and document the dependency.
CREATE EXTENSION IF NOT EXISTS citext;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pgcrypto;--> statement-breakpoint

-- Keeps updated_at current on every UPDATE (attached per table in 0002 and later migrations).
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;--> statement-breakpoint

-- The user id for row-level security, set per transaction by withUserTx():
--   SELECT set_config('app.current_user_id', '<uuid>', true)
-- After a transaction-local set_config ends, a pooled session keeps '' (not NULL),
-- so '' is treated as "no user" instead of failing the uuid cast.
CREATE OR REPLACE FUNCTION app_current_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.current_user_id', true), '')::uuid
$$;
