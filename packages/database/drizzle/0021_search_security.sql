-- Phase 8: embeddings belong to one person, like the mail and events they come from.
GRANT SELECT, INSERT, UPDATE, DELETE ON embeddings TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON embeddings TO app_system;--> statement-breakpoint
ALTER TABLE embeddings ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE embeddings FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY embeddings_owner ON embeddings FOR ALL TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());