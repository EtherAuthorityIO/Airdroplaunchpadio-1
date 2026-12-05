CREATE TABLE "dashboard_announcements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_by" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dashboard_announcement_status_valid" CHECK ("dashboard_announcements"."status" IN ('draft', 'published')),
	CONSTRAINT "dashboard_announcement_subject_not_blank" CHECK (length(trim("dashboard_announcements"."subject")) > 0),
	CONSTRAINT "dashboard_announcement_body_not_blank" CHECK (length(trim("dashboard_announcements"."body")) > 0)
);
--> statement-breakpoint
ALTER TABLE "in_app_notifications" DROP CONSTRAINT "in_app_notification_kind_valid";--> statement-breakpoint
ALTER TABLE "in_app_notifications" ADD COLUMN "announcement_id" uuid;--> statement-breakpoint
ALTER TABLE "footer_settings" ADD COLUMN "telegram_channel_url" text;--> statement-breakpoint
ALTER TABLE "footer_settings" ADD COLUMN "telegram_group_url" text;--> statement-breakpoint
ALTER TABLE "dashboard_announcements" ADD CONSTRAINT "dashboard_announcements_created_by_app_users_clerk_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dashboard_announcements_status_created_idx" ON "dashboard_announcements" USING btree ("status","created_at");--> statement-breakpoint
ALTER TABLE "in_app_notifications" ADD CONSTRAINT "in_app_notifications_announcement_id_dashboard_announcements_id_fk" FOREIGN KEY ("announcement_id") REFERENCES "public"."dashboard_announcements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "in_app_notifications_announcement_recipient_unique" ON "in_app_notifications" USING btree ("announcement_id","clerk_user_id");--> statement-breakpoint
ALTER TABLE "in_app_notifications" ADD CONSTRAINT "in_app_notification_kind_valid" CHECK ("in_app_notifications"."kind" IN ('service', 'marketing', 'announcement'));