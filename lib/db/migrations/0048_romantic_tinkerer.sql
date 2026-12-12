CREATE TABLE "referral_sponsor_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"referred_user_id" text NOT NULL,
	"previous_referrer_user_id" text,
	"new_referrer_user_id" text,
	"referral_code_used" text,
	"assignment_source" text NOT NULL,
	"actor_user_id" text,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "referral_sponsor_audit_source_valid" CHECK ("referral_sponsor_audit_logs"."assignment_source" IN ('referral_link', 'user_edited', 'default_sponsor', 'admin_correction'))
);
--> statement-breakpoint
CREATE TABLE "user_telegram_handle_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text NOT NULL,
	"telegram_user_id" text,
	"telegram_username" text NOT NULL,
	"normalized_username" text NOT NULL,
	"change_source" text DEFAULT 'telegram_verification' NOT NULL,
	"changed_by_user_id" text,
	"reason" text,
	"active_from" timestamp with time zone DEFAULT now() NOT NULL,
	"active_until" timestamp with time zone,
	CONSTRAINT "user_telegram_handle_history_source_valid" CHECK ("user_telegram_handle_history"."change_source" IN ('telegram_verification', 'user_profile_update', 'admin_correction'))
);
--> statement-breakpoint
ALTER TABLE "app_users" ADD COLUMN "internal_user_id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "telegram_onboarding_settings" ADD COLUMN "company_telegram_handle" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "telegram_onboarding_settings" ADD COLUMN "qr_code_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "telegram_onboarding_settings" ADD COLUMN "default_sponsor_user_id" text;--> statement-breakpoint
ALTER TABLE "user_telegram_onboarding" ADD COLUMN "normalized_telegram_username" text;--> statement-breakpoint
ALTER TABLE "referral_sponsor_audit_logs" ADD CONSTRAINT "referral_sponsor_audit_logs_referred_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("referred_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_sponsor_audit_logs" ADD CONSTRAINT "referral_sponsor_audit_logs_previous_referrer_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("previous_referrer_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_sponsor_audit_logs" ADD CONSTRAINT "referral_sponsor_audit_logs_new_referrer_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("new_referrer_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_sponsor_audit_logs" ADD CONSTRAINT "referral_sponsor_audit_logs_actor_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_telegram_handle_history" ADD CONSTRAINT "user_telegram_handle_history_clerk_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("clerk_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_telegram_handle_history" ADD CONSTRAINT "user_telegram_handle_history_changed_by_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("changed_by_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "referral_sponsor_audit_referred_idx" ON "referral_sponsor_audit_logs" USING btree ("referred_user_id","created_at");--> statement-breakpoint
CREATE INDEX "referral_sponsor_audit_created_idx" ON "referral_sponsor_audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "user_telegram_handle_history_user_idx" ON "user_telegram_handle_history" USING btree ("clerk_user_id","active_from");--> statement-breakpoint
CREATE INDEX "user_telegram_handle_history_norm_idx" ON "user_telegram_handle_history" USING btree ("normalized_username","active_from");--> statement-breakpoint
ALTER TABLE "telegram_onboarding_settings" ADD CONSTRAINT "telegram_onboarding_settings_default_sponsor_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("default_sponsor_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "app_users_internal_user_id_unique" ON "app_users" USING btree ("internal_user_id");--> statement-breakpoint
CREATE INDEX "user_telegram_onboarding_norm_username_idx" ON "user_telegram_onboarding" USING btree ("normalized_telegram_username") WHERE "user_telegram_onboarding"."normalized_telegram_username" IS NOT NULL;