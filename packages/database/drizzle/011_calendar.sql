CREATE TYPE "public"."calendar_event_status" AS ENUM('confirmed', 'tentative');--> statement-breakpoint
CREATE TYPE "public"."calendar_response" AS ENUM('needs_action', 'accepted', 'tentative', 'declined');--> statement-breakpoint
CREATE TABLE "calendar_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"connected_account_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"calendar_id" text DEFAULT 'primary' NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"description" text,
	"location" text DEFAULT '' NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"all_day" boolean DEFAULT false NOT NULL,
	"timezone" text,
	"attendees" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"organizer_email" text,
	"is_organizer" boolean DEFAULT true NOT NULL,
	"my_response" "calendar_response",
	"meet_url" text,
	"html_link" text,
	"status" "calendar_event_status" DEFAULT 'confirmed' NOT NULL,
	"recurring_event_id" text,
	"recurrence" jsonb,
	"etag" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "calendar_events_user_external_key" UNIQUE("user_id","external_id"),
	CONSTRAINT "calendar_events_end_after_start" CHECK ("calendar_events"."end_at" >= "calendar_events"."start_at"),
	CONSTRAINT "calendar_events_title_len" CHECK (char_length("calendar_events"."title") <= 1024),
	CONSTRAINT "calendar_events_location_len" CHECK (char_length("calendar_events"."location") <= 1024),
	CONSTRAINT "calendar_events_description_len" CHECK (char_length("calendar_events"."description") <= 8192),
	CONSTRAINT "calendar_events_links_https" CHECK (("calendar_events"."meet_url" IS NULL OR "calendar_events"."meet_url" LIKE 'https://%') AND ("calendar_events"."html_link" IS NULL OR "calendar_events"."html_link" LIKE 'https://%'))
);
--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_connected_account_id_connected_accounts_id_fk" FOREIGN KEY ("connected_account_id") REFERENCES "public"."connected_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "calendar_events_user_start_idx" ON "calendar_events" USING btree ("user_id","start_at");