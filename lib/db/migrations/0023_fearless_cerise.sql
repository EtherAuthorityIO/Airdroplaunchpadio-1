ALTER TABLE "project_campaigns" ADD COLUMN "calendar_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD COLUMN "calendar_short_description" text;--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD COLUMN "calendar_claim_status" text DEFAULT 'not_started' NOT NULL;--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD COLUMN "calendar_claim_url" text;--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD CONSTRAINT "project_campaign_calendar_claim_status_valid" CHECK ("project_campaigns"."calendar_claim_status" IN ('live', 'not_started', 'closed'));--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD CONSTRAINT "project_campaign_calendar_summary_valid" CHECK ("project_campaigns"."calendar_short_description" IS NULL OR char_length("project_campaigns"."calendar_short_description") BETWEEN 1 AND 300);--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD CONSTRAINT "project_campaign_calendar_claim_url_valid" CHECK ("project_campaigns"."calendar_claim_url" IS NULL OR (char_length("project_campaigns"."calendar_claim_url") <= 2048 AND "project_campaigns"."calendar_claim_url" LIKE 'https://%'));