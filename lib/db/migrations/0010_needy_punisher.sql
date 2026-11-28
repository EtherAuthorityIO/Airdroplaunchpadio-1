CREATE TABLE "official_campaign_announcements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"is_published" boolean DEFAULT true NOT NULL,
	"published_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "official_campaign_settings" (
	"id" text PRIMARY KEY DEFAULT 'primary' NOT NULL,
	"campaign_id" uuid,
	"website" text DEFAULT '' NOT NULL,
	"social_links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "official_campaign_settings" ("id", "campaign_id", "website", "social_links")
VALUES ('primary', NULL, '', '[]'::jsonb);
--> statement-breakpoint
ALTER TABLE "project_campaigns" ALTER COLUMN "project_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD COLUMN "is_official" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "official_campaign_announcements" ADD CONSTRAINT "official_campaign_announcements_created_by_app_users_clerk_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "official_campaign_settings" ADD CONSTRAINT "official_campaign_settings_campaign_id_project_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."project_campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "official_campaign_settings" ADD CONSTRAINT "official_campaign_settings_updated_by_app_users_clerk_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "official_campaign_announcements_published_idx" ON "official_campaign_announcements" USING btree ("is_published","published_at");--> statement-breakpoint
CREATE INDEX "official_campaign_announcements_created_idx" ON "official_campaign_announcements" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "official_campaign_settings_campaign_idx" ON "official_campaign_settings" USING btree ("campaign_id") WHERE "official_campaign_settings"."campaign_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "project_campaign_single_official_idx" ON "project_campaigns" USING btree ("is_official") WHERE "project_campaigns"."is_official" = true;--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD CONSTRAINT "project_campaign_scope_valid" CHECK (("project_campaigns"."is_official" = true AND "project_campaigns"."project_id" IS NULL) OR ("project_campaigns"."is_official" = false AND "project_campaigns"."project_id" IS NOT NULL));