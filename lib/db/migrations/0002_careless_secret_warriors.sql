CREATE TABLE "admin_activity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" text,
	"action" text NOT NULL,
	"target_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_campaign_recipients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"clerk_user_id" text NOT NULL,
	"email" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"provider_message_id" text,
	"last_error" text,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_campaign_recipient_status_valid" CHECK ("email_campaign_recipients"."status" IN ('queued', 'sent', 'failed')),
	CONSTRAINT "email_campaign_recipient_attempts_nonnegative" CHECK ("email_campaign_recipients"."attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "email_campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_by" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"category" text NOT NULL,
	"audience" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"recipient_count" integer NOT NULL,
	"sent_count" integer DEFAULT 0 NOT NULL,
	"failed_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_campaign_category_valid" CHECK ("email_campaigns"."category" IN ('service', 'marketing')),
	CONSTRAINT "email_campaign_audience_valid" CHECK ("email_campaigns"."audience" IN ('all_registered', 'subscribed')),
	CONSTRAINT "email_campaign_status_valid" CHECK ("email_campaigns"."status" IN ('queued', 'sending', 'sent', 'partial', 'failed')),
	CONSTRAINT "email_campaign_counts_nonnegative" CHECK ("email_campaigns"."recipient_count" >= 0 AND "email_campaigns"."sent_count" >= 0 AND "email_campaigns"."failed_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "email_settings" (
	"id" text PRIMARY KEY DEFAULT 'primary' NOT NULL,
	"sender_name" text,
	"sender_email" text,
	"reply_to_email" text,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_settings_singleton" CHECK ("email_settings"."id" = 'primary')
);
--> statement-breakpoint
CREATE TABLE "in_app_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text NOT NULL,
	"campaign_id" uuid,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"kind" text NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "in_app_notification_kind_valid" CHECK ("in_app_notifications"."kind" IN ('service', 'marketing'))
);
--> statement-breakpoint
CREATE TABLE "signup_email_otp_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"normalized_email" text NOT NULL,
	"code_hash" text NOT NULL,
	"requester_ip_hash" text NOT NULL,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"cooldown_until" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "signup_email_otp_attempts_nonnegative" CHECK ("signup_email_otp_challenges"."failed_attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "signup_email_otp_rate_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_key_hash" text NOT NULL,
	"ip_hash" text NOT NULL,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "signup_email_otp_rate_kind_valid" CHECK ("signup_email_otp_rate_events"."kind" IN ('request', 'failed_verify'))
);
--> statement-breakpoint
ALTER TABLE "app_users" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "app_users" ADD COLUMN "normalized_email" text;--> statement-breakpoint
ALTER TABLE "app_users" ADD COLUMN "email_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app_users" ADD COLUMN "marketing_subscribed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app_users" ADD COLUMN "marketing_subscribed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "admin_activity" ADD CONSTRAINT "admin_activity_actor_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_campaign_recipients" ADD CONSTRAINT "email_campaign_recipients_campaign_id_email_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."email_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_campaign_recipients" ADD CONSTRAINT "email_campaign_recipients_clerk_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("clerk_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_campaigns" ADD CONSTRAINT "email_campaigns_created_by_app_users_clerk_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_settings" ADD CONSTRAINT "email_settings_updated_by_app_users_clerk_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "in_app_notifications" ADD CONSTRAINT "in_app_notifications_clerk_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("clerk_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "in_app_notifications" ADD CONSTRAINT "in_app_notifications_campaign_id_email_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."email_campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_activity_created_at_idx" ON "admin_activity" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "email_campaign_recipient_unique" ON "email_campaign_recipients" USING btree ("campaign_id","clerk_user_id");--> statement-breakpoint
CREATE INDEX "email_campaign_recipients_queue_idx" ON "email_campaign_recipients" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "email_campaigns_created_at_idx" ON "email_campaigns" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "in_app_notifications_user_created_idx" ON "in_app_notifications" USING btree ("clerk_user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "signup_email_otp_normalized_unique" ON "signup_email_otp_challenges" USING btree ("normalized_email");--> statement-breakpoint
CREATE INDEX "signup_email_otp_expiry_idx" ON "signup_email_otp_challenges" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "signup_email_otp_rate_account_created_idx" ON "signup_email_otp_rate_events" USING btree ("account_key_hash","created_at");--> statement-breakpoint
CREATE INDEX "signup_email_otp_rate_ip_created_idx" ON "signup_email_otp_rate_events" USING btree ("ip_hash","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "app_users_normalized_email_unique" ON "app_users" USING btree ("normalized_email") WHERE "app_users"."normalized_email" IS NOT NULL;