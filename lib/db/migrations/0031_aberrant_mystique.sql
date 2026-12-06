CREATE TABLE "browser_push_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"notification_id" uuid NOT NULL,
	"subscription_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"http_status" integer,
	"reason" text,
	"attempted_at" timestamp with time zone,
	"accepted_at" timestamp with time zone,
	"display_requested_at" timestamp with time zone,
	"clicked_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "browser_push_delivery_status" CHECK ("browser_push_deliveries"."status" IN ('pending','attempting','accepted','failed','unknown','skipped'))
);
--> statement-breakpoint
CREATE TABLE "browser_push_media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"notification_id" uuid NOT NULL,
	"object_path" text NOT NULL,
	"temporary_object_path" text,
	"content_type" text,
	"size" integer,
	"width" integer,
	"height" integer,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "browser_push_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"destination_url" text,
	"media_id" uuid,
	"media_kind" text DEFAULT 'image' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"scheduled_at" timestamp with time zone,
	"queued_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"failure_code" text,
	"created_by" text,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "browser_push_notification_status" CHECK ("browser_push_notifications"."status" IN ('draft','scheduled','sending','sent','partial','failed')),
	CONSTRAINT "browser_push_media_kind" CHECK ("browser_push_notifications"."media_kind" IN ('image','icon')),
	CONSTRAINT "browser_push_version_positive" CHECK ("browser_push_notifications"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "browser_push_settings" (
	"id" text PRIMARY KEY DEFAULT 'primary' NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"public_key" text,
	"private_key_cipher" text,
	"contact_subject" text DEFAULT 'mailto:contact@airdroplaunchpad.com' NOT NULL,
	"ttl_seconds" integer DEFAULT 86400 NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "browser_push_singleton" CHECK ("browser_push_settings"."id" = 'primary'),
	CONSTRAINT "browser_push_ttl_valid" CHECK ("browser_push_settings"."ttl_seconds" BETWEEN 60 AND 2419200)
);
--> statement-breakpoint
CREATE TABLE "browser_push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"endpoint_hash" text NOT NULL,
	"identity_hash" text NOT NULL,
	"subscription_cipher" text NOT NULL,
	"management_hash" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"disabled_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "browser_push_deliveries" ADD CONSTRAINT "browser_push_deliveries_notification_id_browser_push_notifications_id_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."browser_push_notifications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_push_deliveries" ADD CONSTRAINT "browser_push_deliveries_subscription_id_browser_push_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."browser_push_subscriptions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_push_media" ADD CONSTRAINT "browser_push_media_notification_id_browser_push_notifications_id_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."browser_push_notifications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_push_notifications" ADD CONSTRAINT "browser_push_notifications_media_id_browser_push_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."browser_push_media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_push_notifications" ADD CONSTRAINT "browser_push_notifications_created_by_app_users_clerk_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_push_settings" ADD CONSTRAINT "browser_push_settings_updated_by_app_users_clerk_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "browser_push_delivery_unique" ON "browser_push_deliveries" USING btree ("notification_id","subscription_id");--> statement-breakpoint
CREATE INDEX "browser_push_delivery_queue_idx" ON "browser_push_deliveries" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "browser_push_due_idx" ON "browser_push_notifications" USING btree ("status","scheduled_at");--> statement-breakpoint
CREATE UNIQUE INDEX "browser_push_endpoint_unique" ON "browser_push_subscriptions" USING btree ("endpoint_hash");--> statement-breakpoint
CREATE INDEX "browser_push_active_idx" ON "browser_push_subscriptions" USING btree ("active");