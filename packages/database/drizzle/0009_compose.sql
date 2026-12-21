CREATE TYPE "public"."scheduled_action_kind" AS ENUM('send_email');--> statement-breakpoint
CREATE TYPE "public"."scheduled_action_status" AS ENUM('pending', 'running', 'done', 'cancelled', 'failed');--> statement-breakpoint
CREATE TABLE "scheduled_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" "scheduled_action_kind" NOT NULL,
	"payload" jsonb NOT NULL,
	"run_at" timestamp with time zone NOT NULL,
	"status" "scheduled_action_status" DEFAULT 'pending' NOT NULL,
	"error" text,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scheduled_actions_error_length" CHECK (length("scheduled_actions"."error") <= 200)
);
--> statement-breakpoint
CREATE TABLE "mail_uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"size" integer NOT NULL,
	"data" "bytea" NOT NULL,
	"expires_at" timestamp with time zone DEFAULT now() + interval '1 day' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mail_uploads_filename_length" CHECK (length("mail_uploads"."filename") BETWEEN 1 AND 255),
	CONSTRAINT "mail_uploads_mime_type_length" CHECK (length("mail_uploads"."mime_type") BETWEEN 1 AND 255),
	CONSTRAINT "mail_uploads_size_range" CHECK ("mail_uploads"."size" BETWEEN 0 AND 10485760),
	CONSTRAINT "mail_uploads_size_matches" CHECK ("mail_uploads"."size" = octet_length("mail_uploads"."data"))
);
--> statement-breakpoint
ALTER TABLE "scheduled_actions" ADD CONSTRAINT "scheduled_actions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_uploads" ADD CONSTRAINT "mail_uploads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "scheduled_actions_status_run_at_idx" ON "scheduled_actions" USING btree ("status","run_at");--> statement-breakpoint
CREATE INDEX "scheduled_actions_user_id_idx" ON "scheduled_actions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "mail_uploads_user_id_idx" ON "mail_uploads" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "mail_uploads_expires_at_idx" ON "mail_uploads" USING btree ("expires_at");