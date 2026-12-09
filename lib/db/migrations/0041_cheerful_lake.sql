CREATE TABLE "telegram_onboarding_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"target_user_id" text NOT NULL,
	"actor_user_id" text,
	"action" text NOT NULL,
	"telegram_user_id" text,
	"details" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "telegram_onboarding_settings" (
	"id" text PRIMARY KEY DEFAULT 'primary' NOT NULL,
	"onboarding_enabled" boolean DEFAULT true NOT NULL,
	"telegram_verification_required" boolean DEFAULT true NOT NULL,
	"account_confirmation_required" boolean DEFAULT true NOT NULL,
	"existing_user_policy" text DEFAULT 'grandfathered' NOT NULL,
	"existing_user_cutoff_at" timestamp with time zone DEFAULT now() NOT NULL,
	"official_group_title" text DEFAULT 'Airdrop Launchpad Official Telegram Group' NOT NULL,
	"official_group_url" text DEFAULT '' NOT NULL,
	"official_group_chat_id" text,
	"bot_username" text DEFAULT '' NOT NULL,
	"welcome_headline" text DEFAULT 'Welcome to Airdrop Launchpad!' NOT NULL,
	"welcome_message" text DEFAULT 'Join our official Telegram community, verify your Telegram account, and confirm your account details to activate your personal referral link and unlock your User Dashboard.' NOT NULL,
	"instructions" text DEFAULT '1. Join the official Airdrop Launchpad Telegram group using the button or QR code.
2. Click Verify Telegram Account and start our verification bot in Telegram.
3. Confirm your account details to activate your personal referral link.' NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "telegram_onboarding_settings_singleton" CHECK ("telegram_onboarding_settings"."id" = 'primary'),
	CONSTRAINT "telegram_onboarding_settings_policy_valid" CHECK ("telegram_onboarding_settings"."existing_user_policy" IN ('grandfathered', 'require_onboarding'))
);
--> statement-breakpoint
CREATE TABLE "telegram_verification_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"telegram_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_telegram_onboarding" (
	"clerk_user_id" text PRIMARY KEY NOT NULL,
	"telegram_user_id" text,
	"telegram_username" text,
	"telegram_first_name" text,
	"telegram_last_name" text,
	"telegram_verification_status" text DEFAULT 'unverified' NOT NULL,
	"telegram_verified_at" timestamp with time zone,
	"telegram_membership_checked_at" timestamp with time zone,
	"telegram_membership_status" text,
	"account_confirmed_at" timestamp with time zone,
	"referral_link_activated_at" timestamp with time zone,
	"onboarding_completed_at" timestamp with time zone,
	"grandfathered_at" timestamp with time zone,
	"last_failure_reason" text,
	"verification_attempts_in_window" integer DEFAULT 0 NOT NULL,
	"verification_window_started_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_telegram_onboarding_status_valid" CHECK ("user_telegram_onboarding"."telegram_verification_status" IN ('unverified', 'pending', 'verified', 'failed', 'revoked'))
);
--> statement-breakpoint
ALTER TABLE "telegram_onboarding_audit_logs" ADD CONSTRAINT "telegram_onboarding_audit_logs_target_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("target_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_onboarding_audit_logs" ADD CONSTRAINT "telegram_onboarding_audit_logs_actor_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_onboarding_settings" ADD CONSTRAINT "telegram_onboarding_settings_updated_by_app_users_clerk_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "telegram_verification_tokens" ADD CONSTRAINT "telegram_verification_tokens_clerk_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("clerk_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_telegram_onboarding" ADD CONSTRAINT "user_telegram_onboarding_clerk_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("clerk_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "telegram_onboarding_audit_logs_target_idx" ON "telegram_onboarding_audit_logs" USING btree ("target_user_id","created_at");--> statement-breakpoint
CREATE INDEX "telegram_onboarding_audit_logs_created_idx" ON "telegram_onboarding_audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "telegram_verification_tokens_hash_unique" ON "telegram_verification_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "telegram_verification_tokens_user_idx" ON "telegram_verification_tokens" USING btree ("clerk_user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "user_telegram_onboarding_telegram_user_id_unique" ON "user_telegram_onboarding" USING btree ("telegram_user_id") WHERE "user_telegram_onboarding"."telegram_user_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "user_telegram_onboarding_status_idx" ON "user_telegram_onboarding" USING btree ("telegram_verification_status","updated_at");--> statement-breakpoint
CREATE INDEX "user_telegram_onboarding_completed_idx" ON "user_telegram_onboarding" USING btree ("onboarding_completed_at");--> statement-breakpoint
INSERT INTO "telegram_onboarding_settings" ("id") VALUES ('primary') ON CONFLICT ("id") DO NOTHING;