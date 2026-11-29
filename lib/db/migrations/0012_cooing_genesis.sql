CREATE TABLE "community_activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" text,
	"country_name" text,
	"event_type" text NOT NULL,
	"campaign_id" uuid,
	"campaign_name" text,
	"token_symbol" text,
	"amount" numeric(78, 18),
	"popup_status" text DEFAULT 'pending' NOT NULL,
	"popup_published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_activity_type_valid" CHECK ("community_activities"."event_type" IN ('user_joined', 'task_completed', 'referral_reward_accrued', 'claim_verified', 'deposit_verified', 'withdrawal_verified')),
	CONSTRAINT "community_activity_popup_status_valid" CHECK ("community_activities"."popup_status" IN ('pending', 'published', 'skipped')),
	CONSTRAINT "community_activity_amount_nonnegative" CHECK ("community_activities"."amount" IS NULL OR "community_activities"."amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "community_activity_settings" (
	"id" text PRIMARY KEY DEFAULT 'primary' NOT NULL,
	"public_enabled" boolean DEFAULT true NOT NULL,
	"notifications_per_minute" integer DEFAULT 1 NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_activity_settings_singleton" CHECK ("community_activity_settings"."id" = 'primary'),
	CONSTRAINT "community_activity_settings_rate_valid" CHECK ("community_activity_settings"."notifications_per_minute" BETWEEN 1 AND 3)
);
--> statement-breakpoint
ALTER TABLE "app_users" ADD COLUMN "country_name" text;--> statement-breakpoint
ALTER TABLE "community_activities" ADD CONSTRAINT "community_activities_actor_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_activities" ADD CONSTRAINT "community_activities_campaign_id_project_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."project_campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_activity_settings" ADD CONSTRAINT "community_activity_settings_updated_by_app_users_clerk_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_activities_created_idx" ON "community_activities" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "community_activities_popup_idx" ON "community_activities" USING btree ("popup_status","created_at");--> statement-breakpoint
CREATE INDEX "community_activities_popup_published_idx" ON "community_activities" USING btree ("popup_published_at");