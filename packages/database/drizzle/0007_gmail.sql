CREATE TYPE "public"."priority_level" AS ENUM('urgent', 'important', 'normal', 'low');--> statement-breakpoint
CREATE TYPE "public"."priority_source" AS ENUM('ai', 'user_override');--> statement-breakpoint
CREATE TABLE "email_priority" (
	"email_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"level" "priority_level" NOT NULL,
	"reason" text,
	"source" "priority_source" NOT NULL,
	"model" text,
	"classified_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_priority_pkey" PRIMARY KEY("email_id"),
	CONSTRAINT "email_priority_reason_len" CHECK (char_length("email_priority"."reason") <= 500)
);
--> statement-breakpoint
CREATE TABLE "emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"connected_account_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"thread_id" text NOT NULL,
	"from_name" text DEFAULT '' NOT NULL,
	"from_email" text DEFAULT '' NOT NULL,
	"to_recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cc" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"subject" text DEFAULT '' NOT NULL,
	"snippet" text DEFAULT '' NOT NULL,
	"body_text" text,
	"label_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"is_unread" boolean DEFAULT false NOT NULL,
	"is_starred" boolean DEFAULT false NOT NULL,
	"is_archived" boolean DEFAULT false NOT NULL,
	"is_trashed" boolean DEFAULT false NOT NULL,
	"has_attachments" boolean DEFAULT false NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"search_tsv" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('simple', coalesce(subject, '')), 'A') || setweight(to_tsvector('simple', coalesce(from_name, '') || ' ' || coalesce(from_email, '')), 'B') || setweight(to_tsvector('simple', coalesce(snippet, '')), 'C') || setweight(to_tsvector('simple', left(coalesce(body_text, ''), 20000)), 'D')) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "emails_user_external_key" UNIQUE("user_id","external_id"),
	CONSTRAINT "emails_subject_len" CHECK (char_length("emails"."subject") <= 2000)
);
--> statement-breakpoint
ALTER TABLE "connected_accounts" ADD COLUMN "backfilled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "email_priority" ADD CONSTRAINT "email_priority_email_id_emails_id_fk" FOREIGN KEY ("email_id") REFERENCES "public"."emails"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_priority" ADD CONSTRAINT "email_priority_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emails" ADD CONSTRAINT "emails_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emails" ADD CONSTRAINT "emails_connected_account_id_connected_accounts_id_fk" FOREIGN KEY ("connected_account_id") REFERENCES "public"."connected_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "email_priority_user_level_idx" ON "email_priority" USING btree ("user_id","level");--> statement-breakpoint
CREATE INDEX "emails_user_received_idx" ON "emails" USING btree ("user_id","received_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "emails_user_thread_idx" ON "emails" USING btree ("user_id","thread_id");--> statement-breakpoint
CREATE INDEX "emails_label_ids_idx" ON "emails" USING gin ("label_ids");--> statement-breakpoint
CREATE INDEX "emails_search_idx" ON "emails" USING gin ("search_tsv");--> statement-breakpoint
CREATE INDEX "emails_user_unread_idx" ON "emails" USING btree ("user_id","received_at" DESC NULLS LAST) WHERE "emails"."is_unread";