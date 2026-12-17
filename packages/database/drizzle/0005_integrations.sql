CREATE TYPE "public"."integration_status" AS ENUM('not_connected', 'connecting', 'connected', 'needs_reconnect', 'error', 'disconnected');--> statement-breakpoint
CREATE TYPE "public"."provider" AS ENUM('gmail', 'google_calendar', 'google_meet', 'google_drive', 'google_sheets', 'google_docs', 'slack', 'github', 'jira');--> statement-breakpoint
CREATE TABLE "connected_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" "provider" NOT NULL,
	"status" "integration_status" DEFAULT 'not_connected' NOT NULL,
	"account_email" text,
	"corsair_account_id" text,
	"scopes" text[] DEFAULT '{}'::text[] NOT NULL,
	"return_to" text,
	"connect_started_at" timestamp with time zone,
	"connected_at" timestamp with time zone,
	"last_synced_at" timestamp with time zone,
	"last_webhook_at" timestamp with time zone,
	"watch_expires_at" timestamp with time zone,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connected_accounts_user_provider_key" UNIQUE("user_id","provider"),
	CONSTRAINT "connected_accounts_return_to_len" CHECK (char_length("connected_accounts"."return_to") <= 2048),
	CONSTRAINT "connected_accounts_error_len" CHECK (char_length("connected_accounts"."error_message") <= 500)
);
--> statement-breakpoint
ALTER TABLE "connected_accounts" ADD CONSTRAINT "connected_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connected_accounts_user_status_idx" ON "connected_accounts" USING btree ("user_id","status");