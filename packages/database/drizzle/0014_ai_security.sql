-- AI keys, provider catalog, plan limits and AI usage (Phase 5A): triggers, grants,
-- row-level security and the seeded configuration (D30, D92).
CREATE TRIGGER ai_keys_set_updated_at BEFORE UPDATE ON ai_keys
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER ai_provider_catalog_set_updated_at BEFORE UPDATE ON ai_provider_catalog
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER plan_limits_set_updated_at BEFORE UPDATE ON plan_limits
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER ai_usage_set_updated_at BEFORE UPDATE ON ai_usage
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint

-- Global configuration: everyone reads, only the system writes.
GRANT SELECT ON ai_provider_catalog, plan_limits TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_provider_catalog, plan_limits TO app_system;--> statement-breakpoint

-- People's own keys: add, change model, remove (hard delete, SECURITY §5).
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_keys TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_keys TO app_system;--> statement-breakpoint
-- Usage only ever counts up for a person; app_user can't delete it.
GRANT SELECT, INSERT, UPDATE ON ai_usage TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_usage TO app_system;--> statement-breakpoint

ALTER TABLE ai_keys ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE ai_keys FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY ai_keys_owner ON ai_keys FOR ALL TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());--> statement-breakpoint
ALTER TABLE ai_usage ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE ai_usage FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY ai_usage_owner ON ai_usage FOR ALL TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());--> statement-breakpoint

-- Providers and their model allowlists (checked 2026-12-25: GPT-4o mini shuts down
-- 2027-01-14, replaced by gpt-6-luna; Google recommends gemini-3.5-flash-lite).
INSERT INTO ai_provider_catalog (provider, display_name, console_url, key_prefix, required_plan, models, sort_order) VALUES
  ('openai', 'OpenAI', 'https://platform.openai.com/api-keys', 'sk-', 'free',
   '[{"id":"gpt-6-luna","label":"GPT-6 Luna","tier":"standard"},{"id":"gpt-6-sol","label":"GPT-6 Sol","tier":"large"}]', 1),
  ('gemini', 'Google Gemini', 'https://aistudio.google.com/apikey', 'AIza', 'pro',
   '[{"id":"gemini-3.5-flash-lite","label":"Gemini 3.5 Flash-Lite","tier":"standard"},{"id":"gemini-3.8-flash","label":"Gemini 3.8 Flash","tier":"large"}]', 2),
  ('anthropic', 'Anthropic (Claude)', 'https://console.anthropic.com/settings/keys', 'sk-ant-', 'pro',
   '[{"id":"claude-haiku-5-5","label":"Claude Haiku 5.5","tier":"standard"},{"id":"claude-sonnet-5-5","label":"Claude Sonnet 5.5","tier":"large"}]', 3);--> statement-breakpoint

-- Plans (D30, Q14): Pro ₹499/month; daily caps on the app's own AI key.
INSERT INTO plan_limits (plan, price_amount, currency, ai_chat_per_day, ai_classify_per_day, ai_embed_per_day) VALUES
  ('free', 0, 'INR', 0, 0, 0),
  ('pro', 49900, 'INR', 200, 2000, 5000);