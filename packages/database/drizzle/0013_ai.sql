CREATE TYPE "public"."ai_metric" AS ENUM('chat', 'classify', 'embed');--> statement-breakpoint
CREATE TYPE "public"."ai_provider" AS ENUM('openai', 'gemini', 'anthropic');--> statement-breakpoint
CREATE TABLE "ai_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" "ai_provider" NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	"iv" "bytea" NOT NULL,
	"auth_tag" "bytea" NOT NULL,
	"key_version" smallint NOT NULL,
	"last4" text NOT NULL,
	"model" text,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_keys_user_provider_key" UNIQUE("user_id","provider"),
	CONSTRAINT "ai_keys_last4_len" CHECK (char_length("ai_keys"."last4") BETWEEN 1 AND 4),
	CONSTRAINT "ai_keys_iv_len" CHECK (octet_length("ai_keys"."iv") = 12),
	CONSTRAINT "ai_keys_tag_len" CHECK (octet_length("ai_keys"."auth_tag") = 16),
	CONSTRAINT "ai_keys_key_version" CHECK ("ai_keys"."key_version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "ai_provider_catalog" (
	"provider" "ai_provider" PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"console_url" text NOT NULL,
	"key_prefix" text NOT NULL,
	"required_plan" "plan" DEFAULT 'free' NOT NULL,
	"models" jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_provider_catalog_console_https" CHECK ("ai_provider_catalog"."console_url" LIKE 'https://%'),
	CONSTRAINT "ai_provider_catalog_models_array" CHECK (jsonb_typeof("ai_provider_catalog"."models") = 'array')
);
--> statement-breakpoint
CREATE TABLE "ai_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"day" text NOT NULL,
	"metric" "ai_metric" NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_usage_user_day_metric_key" UNIQUE("user_id","day","metric"),
	CONSTRAINT "ai_usage_count_non_negative" CHECK ("ai_usage"."count" >= 0),
	CONSTRAINT "ai_usage_day_format" CHECK ("ai_usage"."day" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
);
--> statement-breakpoint
CREATE TABLE "plan_limits" (
	"plan" "plan" PRIMARY KEY NOT NULL,
	"price_amount" integer NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"razorpay_plan_id" text,
	"ai_chat_per_day" integer NOT NULL,
	"ai_classify_per_day" integer NOT NULL,
	"ai_embed_per_day" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plan_limits_non_negative" CHECK ("plan_limits"."price_amount" >= 0 AND "plan_limits"."ai_chat_per_day" >= 0 AND "plan_limits"."ai_classify_per_day" >= 0 AND "plan_limits"."ai_embed_per_day" >= 0)
);
--> statement-breakpoint
ALTER TABLE "ai_keys" ADD CONSTRAINT "ai_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_user_idx" ON "ai_usage" USING btree ("user_id");