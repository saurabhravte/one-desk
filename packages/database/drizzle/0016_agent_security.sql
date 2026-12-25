-- The assistant's conversations (Phase 5, T5.5): triggers, grants and row-level
-- security, as in 0002. A person reads, writes and deletes only their own.
CREATE TRIGGER agent_sessions_set_updated_at BEFORE UPDATE ON agent_sessions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER agent_messages_set_updated_at BEFORE UPDATE ON agent_messages
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON agent_sessions, agent_messages TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON agent_sessions, agent_messages TO app_system;--> statement-breakpoint

ALTER TABLE agent_sessions ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE agent_sessions FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY agent_sessions_owner ON agent_sessions FOR ALL TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());--> statement-breakpoint
ALTER TABLE agent_messages ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE agent_messages FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- A message must belong to the person AND sit in one of their own conversations.
CREATE POLICY agent_messages_owner ON agent_messages FOR ALL TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (
    user_id = app_current_user_id()
    AND EXISTS (
      SELECT 1 FROM agent_sessions s
      WHERE s.id = session_id AND s.user_id = app_current_user_id()
    )
  );