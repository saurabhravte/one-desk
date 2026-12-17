-- connected_accounts (T2.3): trigger, grants and row-level security, as in 0002.
CREATE TRIGGER connected_accounts_set_updated_at BEFORE UPDATE ON connected_accounts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint

-- app_user reads and writes its own rows (connect, finish, disconnect); never deletes:
-- a disconnect keeps the row as 'disconnected'. Account deletion cascades from users.
GRANT SELECT, INSERT, UPDATE ON connected_accounts TO app_user;--> statement-breakpoint
-- app_system: jobs (backfill, watch renewal) and webhooks.
GRANT SELECT, INSERT, UPDATE, DELETE ON connected_accounts TO app_system;--> statement-breakpoint

ALTER TABLE connected_accounts ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE connected_accounts FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY connected_accounts_owner ON connected_accounts FOR ALL TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());