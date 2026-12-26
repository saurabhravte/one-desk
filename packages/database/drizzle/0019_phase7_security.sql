-- Phase 7: triggers, grants and row-level security for feature requests and billing.
CREATE TRIGGER feature_requests_set_updated_at BEFORE UPDATE ON feature_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER subscriptions_set_updated_at BEFORE UPDATE ON subscriptions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER payments_set_updated_at BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint

-- Feature requests are shared: everyone signed in reads them all; a person adds their
-- own. Status changes (admins) and vote counts are not app_user's to write.
GRANT SELECT, INSERT ON feature_requests TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON feature_votes TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON feature_requests, feature_votes TO app_system;--> statement-breakpoint
ALTER TABLE feature_requests ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE feature_requests FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY feature_requests_read ON feature_requests FOR SELECT TO app_user USING (true);--> statement-breakpoint
CREATE POLICY feature_requests_add ON feature_requests FOR INSERT TO app_user
  WITH CHECK (user_id = app_current_user_id() AND vote_count = 0 AND status = 'open');--> statement-breakpoint
ALTER TABLE feature_votes ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE feature_votes FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- A person sees and changes only their own votes (who voted for what stays private).
CREATE POLICY feature_votes_owner ON feature_votes FOR ALL TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());--> statement-breakpoint

-- vote_count is recounted after every vote change, including votes removed when an
-- account is deleted (T7.4). The function runs as its owner (app_migrator); these two
-- policies let only that owner count all votes and write the count.
CREATE POLICY feature_votes_counter ON feature_votes FOR SELECT TO app_migrator USING (true);--> statement-breakpoint
CREATE POLICY feature_requests_counter_read ON feature_requests FOR SELECT TO app_migrator USING (true);--> statement-breakpoint
CREATE POLICY feature_requests_counter_write ON feature_requests FOR UPDATE TO app_migrator
  USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE FUNCTION feature_votes_recount() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  target uuid := COALESCE(NEW.request_id, OLD.request_id);
BEGIN
  UPDATE feature_requests
     SET vote_count = (SELECT count(*) FROM feature_votes v WHERE v.request_id = target)
   WHERE id = target;
  RETURN NULL;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION feature_votes_recount() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER feature_votes_recount AFTER INSERT OR DELETE ON feature_votes
  FOR EACH ROW EXECUTE FUNCTION feature_votes_recount();--> statement-breakpoint

-- When the author's account goes, the request stays without their name (T7.4, D19).
CREATE FUNCTION feature_requests_forget_author() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.user_id IS NULL THEN
    NEW.author_label := NULL;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER feature_requests_forget_author BEFORE UPDATE OF user_id ON feature_requests
  FOR EACH ROW EXECUTE FUNCTION feature_requests_forget_author();--> statement-breakpoint

-- Billing: a person reads their own subscriptions and payments. They start a
-- subscription and ask to cancel it; every status change and every payment comes from
-- verified Razorpay webhooks, written as app_system (D22).
GRANT SELECT, INSERT ON subscriptions TO app_user;--> statement-breakpoint
GRANT UPDATE (cancel_at_period_end) ON subscriptions TO app_user;--> statement-breakpoint
GRANT SELECT ON payments TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON subscriptions, payments TO app_system;--> statement-breakpoint
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE subscriptions FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY subscriptions_read ON subscriptions FOR SELECT TO app_user
  USING (user_id = app_current_user_id());--> statement-breakpoint
CREATE POLICY subscriptions_start ON subscriptions FOR INSERT TO app_user
  WITH CHECK (user_id = app_current_user_id() AND status = 'created');--> statement-breakpoint
CREATE POLICY subscriptions_cancel ON subscriptions FOR UPDATE TO app_user
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());--> statement-breakpoint
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE payments FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY payments_owner ON payments FOR SELECT TO app_user
  USING (user_id = app_current_user_id());