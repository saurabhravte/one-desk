-- emails + email_priority (T3.1): triggers, grants and row-level security, as in 0002.
CREATE TRIGGER emails_set_updated_at BEFORE UPDATE ON emails
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER email_priority_set_updated_at BEFORE UPDATE ON email_priority
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint

-- app_user: reads its mail, imports/syncs it, applies its own actions, and deletes
-- its copies when Gmail is disconnected (D82). Priority overrides are its own rows.
GRANT SELECT, INSERT, UPDATE, DELETE ON emails TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON email_priority TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON emails, email_priority TO app_system;--> statement-breakpoint

ALTER TABLE emails ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE emails FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY emails_owner ON emails FOR ALL TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());--> statement-breakpoint

ALTER TABLE email_priority ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE email_priority FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY email_priority_owner ON email_priority FOR ALL TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());