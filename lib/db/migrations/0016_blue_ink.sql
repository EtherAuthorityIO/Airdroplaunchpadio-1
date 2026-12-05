ALTER TABLE "app_users" ADD COLUMN "country_code" text;--> statement-breakpoint
ALTER TABLE "community_activities" ADD COLUMN "country_code" text;--> statement-breakpoint
ALTER TABLE "community_activity_settings" ADD COLUMN "enabled_event_types" jsonb DEFAULT '["user_joined","task_completed","referral_reward_accrued","claim_verified","deposit_verified","withdrawal_verified"]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "community_activity_settings" ADD COLUMN "minimum_interval_seconds" integer DEFAULT 20 NOT NULL;--> statement-breakpoint
ALTER TABLE "community_activity_settings" ADD COLUMN "popup_duration_seconds" integer DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "community_activity_settings" ADD COLUMN "max_simultaneous_popups" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "community_activity_settings" ADD CONSTRAINT "community_activity_settings_types_array" CHECK (jsonb_typeof("community_activity_settings"."enabled_event_types") = 'array');--> statement-breakpoint
ALTER TABLE "community_activity_settings" ADD CONSTRAINT "community_activity_settings_interval_valid" CHECK ("community_activity_settings"."minimum_interval_seconds" BETWEEN 1 AND 60);--> statement-breakpoint
ALTER TABLE "community_activity_settings" ADD CONSTRAINT "community_activity_settings_duration_valid" CHECK ("community_activity_settings"."popup_duration_seconds" BETWEEN 5 AND 7);--> statement-breakpoint
ALTER TABLE "community_activity_settings" ADD CONSTRAINT "community_activity_settings_simultaneous_valid" CHECK ("community_activity_settings"."max_simultaneous_popups" BETWEEN 1 AND 3);