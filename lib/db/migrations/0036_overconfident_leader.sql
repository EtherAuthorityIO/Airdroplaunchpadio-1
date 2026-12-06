ALTER TABLE "email_campaign_recipients" DROP CONSTRAINT "email_campaign_recipient_status_valid";--> statement-breakpoint
ALTER TABLE "email_campaigns" DROP CONSTRAINT "email_campaign_counts_nonnegative";--> statement-breakpoint
ALTER TABLE "email_campaigns" ADD COLUMN "public_origin" text;--> statement-breakpoint
ALTER TABLE "email_campaigns" ADD COLUMN "suppressed_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "newsletter_delivery_jobs" ADD COLUMN "public_origin" text NOT NULL;--> statement-breakpoint
ALTER TABLE "email_campaign_recipients" ADD CONSTRAINT "email_campaign_recipient_status_valid" CHECK ("email_campaign_recipients"."status" IN ('queued', 'sent', 'failed', 'suppressed'));--> statement-breakpoint
ALTER TABLE "email_campaigns" ADD CONSTRAINT "email_campaign_counts_nonnegative" CHECK ("email_campaigns"."recipient_count" >= 0 AND "email_campaigns"."sent_count" >= 0 AND "email_campaigns"."failed_count" >= 0 AND "email_campaigns"."suppressed_count" >= 0);