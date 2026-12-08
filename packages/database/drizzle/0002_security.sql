-- updated_at triggers -------------------------------------------------------------------
CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER user_settings_set_updated_at BEFORE UPDATE ON user_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER history_log_set_updated_at BEFORE UPDATE ON history_log
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER webhook_events_set_updated_at BEFORE UPDATE ON webhook_events
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER quotes_set_updated_at BEFORE UPDATE ON quotes
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint

-- Grants ---------------------------------------------------------------------------------
-- app_user: only what user requests need. Profile fields, plan and role change through
-- system paths (Clerk / Razorpay webhooks), so app_user may only touch last_seen_at.
GRANT SELECT ON users TO app_user;--> statement-breakpoint
GRANT UPDATE (last_seen_at) ON users TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON user_settings TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON history_log TO app_user;--> statement-breakpoint
GRANT SELECT ON quotes TO app_user;--> statement-breakpoint
-- app_system (BYPASSRLS): webhooks, jobs, tenant resolution, account deletion.
GRANT SELECT, INSERT, UPDATE, DELETE
  ON users, user_settings, history_log, webhook_events, quotes TO app_system;--> statement-breakpoint
-- Corsair's tables: Corsair's own role, plus app_system for account deletion.
GRANT SELECT, INSERT, UPDATE, DELETE
  ON corsair_integrations, corsair_accounts, corsair_entities, corsair_events, corsair_permissions
  TO app_corsair, app_system;--> statement-breakpoint

-- Row-level security (ENABLE + FORCE; policies only for app_user) -------------------------
ALTER TABLE users ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE users FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY users_owner ON users FOR ALL TO app_user
  USING (id = app_current_user_id())
  WITH CHECK (id = app_current_user_id());--> statement-breakpoint

ALTER TABLE user_settings ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE user_settings FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY user_settings_owner ON user_settings FOR ALL TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());--> statement-breakpoint

ALTER TABLE history_log ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE history_log FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY history_log_owner ON history_log FOR ALL TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());--> statement-breakpoint

-- webhook_events is system-only: RLS on with no app_user policy (deny by default).
ALTER TABLE webhook_events ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE webhook_events FORCE ROW LEVEL SECURITY;
