-- calendar_events (T4.1): trigger, grants and row-level security, as in 0002 and 0008.
CREATE TRIGGER calendar_events_set_updated_at BEFORE UPDATE ON calendar_events
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint

-- app_user: reads its events, imports and reloads them, and deletes its copies when an
-- event is gone from Google or Calendar is disconnected (D82).
GRANT SELECT, INSERT, UPDATE, DELETE ON calendar_events TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON calendar_events TO app_system;--> statement-breakpoint

ALTER TABLE calendar_events ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE calendar_events FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY calendar_events_owner ON calendar_events FOR ALL TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());