CREATE TABLE "newsletter_delivery_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subscriber_id" uuid NOT NULL,
	"confirmation_version" integer NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider_message_id" text,
	"last_error" text,
	"accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "newsletter_delivery_status_valid" CHECK ("newsletter_delivery_jobs"."status" IN ('queued', 'sending', 'accepted', 'failed')),
	CONSTRAINT "newsletter_delivery_attempts_nonnegative" CHECK ("newsletter_delivery_jobs"."attempts" >= 0),
	CONSTRAINT "newsletter_delivery_version_positive" CHECK ("newsletter_delivery_jobs"."confirmation_version" > 0)
);
--> statement-breakpoint
CREATE TABLE "newsletter_rate_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email_hash" text NOT NULL,
	"ip_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "newsletter_subscribers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"canonical_email" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"consented_at" timestamp with time zone DEFAULT now() NOT NULL,
	"confirmed_at" timestamp with time zone,
	"confirmation_version" integer DEFAULT 1 NOT NULL,
	"confirmation_expires_at" timestamp with time zone,
	"unsubscribed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "newsletter_subscriber_status_valid" CHECK ("newsletter_subscribers"."status" IN ('pending', 'active', 'deactivated', 'unsubscribed', 'removed')),
	CONSTRAINT "newsletter_confirmation_version_positive" CHECK ("newsletter_subscribers"."confirmation_version" > 0)
);
--> statement-breakpoint
CREATE TABLE "newsletter_subscription_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subscriber_id" uuid,
	"email" text NOT NULL,
	"canonical_email_hash" text NOT NULL,
	"action" text NOT NULL,
	"actor_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "newsletter_event_action_valid" CHECK ("newsletter_subscription_events"."action" IN ('requested', 'confirmed', 'unsubscribed', 'admin_activated', 'admin_deactivated', 'admin_removed'))
);
--> statement-breakpoint
CREATE TABLE "newsletter_suppressions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"canonical_email_hash" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "newsletter_suppression_reason_valid" CHECK ("newsletter_suppressions"."reason" IN ('unsubscribed', 'admin_removed'))
);
--> statement-breakpoint
DROP INDEX "email_campaign_recipient_unique";--> statement-breakpoint
ALTER TABLE "email_campaign_recipients" ALTER COLUMN "clerk_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "email_campaign_recipients" ADD COLUMN "newsletter_subscriber_id" uuid;--> statement-breakpoint
ALTER TABLE "newsletter_delivery_jobs" ADD CONSTRAINT "newsletter_delivery_jobs_subscriber_id_newsletter_subscribers_id_fk" FOREIGN KEY ("subscriber_id") REFERENCES "public"."newsletter_subscribers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_subscription_events" ADD CONSTRAINT "newsletter_subscription_events_subscriber_id_newsletter_subscribers_id_fk" FOREIGN KEY ("subscriber_id") REFERENCES "public"."newsletter_subscribers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "newsletter_subscription_events" ADD CONSTRAINT "newsletter_subscription_events_actor_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "newsletter_delivery_subscriber_version_unique" ON "newsletter_delivery_jobs" USING btree ("subscriber_id","confirmation_version");--> statement-breakpoint
CREATE INDEX "newsletter_delivery_queue_idx" ON "newsletter_delivery_jobs" USING btree ("status","next_attempt_at","created_at");--> statement-breakpoint
CREATE INDEX "newsletter_rate_email_created_idx" ON "newsletter_rate_events" USING btree ("email_hash","created_at");--> statement-breakpoint
CREATE INDEX "newsletter_rate_ip_created_idx" ON "newsletter_rate_events" USING btree ("ip_hash","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "newsletter_subscribers_canonical_email_unique" ON "newsletter_subscribers" USING btree ("canonical_email");--> statement-breakpoint
CREATE INDEX "newsletter_subscribers_status_created_idx" ON "newsletter_subscribers" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "newsletter_subscribers_confirmation_expiry_idx" ON "newsletter_subscribers" USING btree ("confirmation_expires_at");--> statement-breakpoint
CREATE INDEX "newsletter_events_action_created_idx" ON "newsletter_subscription_events" USING btree ("action","created_at");--> statement-breakpoint
CREATE INDEX "newsletter_events_hash_created_idx" ON "newsletter_subscription_events" USING btree ("canonical_email_hash","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "newsletter_suppressions_email_hash_unique" ON "newsletter_suppressions" USING btree ("canonical_email_hash");--> statement-breakpoint
ALTER TABLE "email_campaign_recipients" ADD CONSTRAINT "email_campaign_recipients_newsletter_subscriber_id_newsletter_subscribers_id_fk" FOREIGN KEY ("newsletter_subscriber_id") REFERENCES "public"."newsletter_subscribers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "email_campaign_recipient_account_unique" ON "email_campaign_recipients" USING btree ("campaign_id","clerk_user_id") WHERE "email_campaign_recipients"."clerk_user_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "email_campaign_recipient_newsletter_unique" ON "email_campaign_recipients" USING btree ("campaign_id","newsletter_subscriber_id") WHERE "email_campaign_recipients"."newsletter_subscriber_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "email_campaign_recipients" ADD CONSTRAINT "email_campaign_recipient_identity_required" CHECK ("email_campaign_recipients"."clerk_user_id" IS NOT NULL OR "email_campaign_recipients"."newsletter_subscriber_id" IS NOT NULL);