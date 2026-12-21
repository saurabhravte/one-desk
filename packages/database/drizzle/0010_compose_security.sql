-- scheduled_actions + mail_uploads (T3.3, T3.6): triggers, grants and row-level security, as in 0002.
CREATE TRIGGER scheduled_actions_set_updated_at BEFORE UPDATE ON scheduled_actions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER mail_uploads_set_updated_at BEFORE UPDATE ON mail_uploads
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint

-- app_user schedules its own sends and can only cancel them (no DELETE: the row is the
-- record of what happened). The send job runs as app_system.
GRANT SELECT, INSERT, UPDATE ON scheduled_actions TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON scheduled_actions TO app_system;--> statement-breakpoint
-- app_user uploads, reads and removes its own attachments; the job and the clean-up
-- run as app_system.
GRANT SELECT, INSERT, DELETE ON mail_uploads TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON mail_uploads TO app_system;--> statement-breakpoint

ALTER TABLE scheduled_actions ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE scheduled_actions FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY scheduled_actions_owner ON scheduled_actions FOR ALL TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());--> statement-breakpoint

ALTER TABLE mail_uploads ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE mail_uploads FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY mail_uploads_owner ON mail_uploads FOR ALL TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());