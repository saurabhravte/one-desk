CREATE TYPE "public"."agent_action_status" AS ENUM('pending', 'running', 'done', 'denied', 'failed', 'expired');--> statement-breakpoint
CREATE TYPE "public"."agent_message_role" AS ENUM('user', 'assistant', 'action');--> statement-breakpoint
CREATE TABLE "agent_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "agent_message_role" NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"action" jsonb,
	"action_status" "agent_action_status",
	"permission_token" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_messages_content_len" CHECK (char_length("agent_messages"."content") <= 20000),
	CONSTRAINT "agent_messages_action_shape" CHECK (("agent_messages"."role" = 'action') = ("agent_messages"."action" IS NOT NULL AND "agent_messages"."action_status" IS NOT NULL)),
	CONSTRAINT "agent_messages_error_len" CHECK (char_length("agent_messages"."error") <= 500)
);
--> statement-breakpoint
CREATE TABLE "agent_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"followup_count" smallint DEFAULT 0 NOT NULL,
	"provider" "ai_provider",
	"model" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_sessions_title_len" CHECK (char_length("agent_sessions"."title") <= 120),
	CONSTRAINT "agent_sessions_followups" CHECK ("agent_sessions"."followup_count" BETWEEN 0 AND 3)
);
--> statement-breakpoint
ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_session_id_agent_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."agent_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_sessions" ADD CONSTRAINT "agent_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_messages_session_created_idx" ON "agent_messages" USING btree ("session_id","created_at");--> statement-breakpoint
CREATE INDEX "agent_messages_user_idx" ON "agent_messages" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "agent_messages_token_idx" ON "agent_messages" USING btree ("permission_token");--> statement-breakpoint
CREATE INDEX "agent_sessions_user_updated_idx" ON "agent_sessions" USING btree ("user_id","updated_at");--> statement-breakpoint
ALTER TABLE "history_log" ADD CONSTRAINT "history_log_agent_session_id_agent_sessions_id_fk" FOREIGN KEY ("agent_session_id") REFERENCES "public"."agent_sessions"("id") ON DELETE set null ON UPDATE no action;