CREATE TABLE "browser_push_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "browser_push_notifications" DROP CONSTRAINT "browser_push_notification_status";--> statement-breakpoint
ALTER TABLE "browser_push_notifications" ADD COLUMN "category_id" uuid;--> statement-breakpoint
ALTER TABLE "browser_push_notifications" ADD COLUMN "category_name_snapshot" text;--> statement-breakpoint
ALTER TABLE "browser_push_notifications" ADD COLUMN "audience_type" text DEFAULT 'all_subscribed' NOT NULL;--> statement-breakpoint
ALTER TABLE "browser_push_notifications" ADD COLUMN "cancelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "browser_push_notifications" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "browser_push_settings" ADD COLUMN "last_test_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "browser_push_settings" ADD COLUMN "last_test_status" text;--> statement-breakpoint
ALTER TABLE "browser_push_settings" ADD COLUMN "last_test_message" text;--> statement-breakpoint
ALTER TABLE "browser_push_subscriptions" ADD COLUMN "user_id" text;--> statement-breakpoint
ALTER TABLE "browser_push_categories" ADD CONSTRAINT "browser_push_categories_created_by_app_users_clerk_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "browser_push_category_slug_unique" ON "browser_push_categories" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "browser_push_category_enabled_idx" ON "browser_push_categories" USING btree ("enabled","sort_order");--> statement-breakpoint
ALTER TABLE "browser_push_notifications" ADD CONSTRAINT "browser_push_notifications_category_id_browser_push_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."browser_push_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "browser_push_subscriptions" ADD CONSTRAINT "browser_push_subscriptions_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "browser_push_category_idx" ON "browser_push_notifications" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "browser_push_user_idx" ON "browser_push_subscriptions" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "browser_push_notifications" ADD CONSTRAINT "browser_push_audience_type" CHECK ("browser_push_notifications"."audience_type" IN ('all_subscribed','signed_in_users','active_recent_30d'));--> statement-breakpoint
ALTER TABLE "browser_push_notifications" ADD CONSTRAINT "browser_push_notification_status" CHECK ("browser_push_notifications"."status" IN ('draft','scheduled','queued','sending','sent','partial','failed','cancelled','archived'));