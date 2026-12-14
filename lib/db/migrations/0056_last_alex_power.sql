ALTER TABLE "community_voting_campaigns" DROP CONSTRAINT "community_voting_campaigns_project_id_projects_id_fk";
--> statement-breakpoint
ALTER TABLE "community_voting_vote_permits" DROP CONSTRAINT "community_voting_vote_permits_campaign_id_community_voting_campaigns_id_fk";
--> statement-breakpoint
ALTER TABLE "community_voting_vote_submissions" DROP CONSTRAINT "community_voting_vote_submissions_campaign_id_community_voting_campaigns_id_fk";
--> statement-breakpoint
ALTER TABLE "community_voting_votes" DROP CONSTRAINT "community_voting_votes_campaign_id_community_voting_campaigns_id_fk";
--> statement-breakpoint
ALTER TABLE "community_voting_campaigns" ADD COLUMN "reward_allocation" text DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "community_voting_campaigns" ADD COLUMN "reward_per_vote" text DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "community_voting_campaigns" ADD COLUMN "max_rewarded_votes" integer;--> statement-breakpoint
ALTER TABLE "community_voting_campaigns" ADD COLUMN "finalized_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "community_voting_campaigns" ADD COLUMN "final_result" text;--> statement-breakpoint
ALTER TABLE "community_voting_campaigns" ADD CONSTRAINT "community_voting_campaigns_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_vote_permits" ADD CONSTRAINT "community_voting_vote_permits_campaign_id_community_voting_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."community_voting_campaigns"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_vote_submissions" ADD CONSTRAINT "community_voting_vote_submissions_campaign_id_community_voting_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."community_voting_campaigns"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_votes" ADD CONSTRAINT "community_voting_votes_campaign_id_community_voting_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."community_voting_campaigns"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_campaigns" ADD CONSTRAINT "community_voting_campaign_reward_allocation_valid" CHECK ("community_voting_campaigns"."reward_allocation" ~ '^[0-9]+(\.[0-9]{1,18})?$');--> statement-breakpoint
ALTER TABLE "community_voting_campaigns" ADD CONSTRAINT "community_voting_campaign_reward_per_vote_valid" CHECK ("community_voting_campaigns"."reward_per_vote" ~ '^[0-9]+(\.[0-9]{1,18})?$');--> statement-breakpoint
ALTER TABLE "community_voting_campaigns" ADD CONSTRAINT "community_voting_campaign_max_rewarded_votes_positive" CHECK ("community_voting_campaigns"."max_rewarded_votes" IS NULL OR "community_voting_campaigns"."max_rewarded_votes" > 0);--> statement-breakpoint
ALTER TABLE "community_voting_campaigns" ADD CONSTRAINT "community_voting_campaign_final_result_valid" CHECK ("community_voting_campaigns"."final_result" IS NULL OR "community_voting_campaigns"."final_result" IN ('approved', 'rejected'));--> statement-breakpoint
ALTER TABLE "community_voting_campaigns" ADD CONSTRAINT "community_voting_campaign_final_result_timestamp" CHECK ("community_voting_campaigns"."final_result" IS NULL OR "community_voting_campaigns"."finalized_at" IS NOT NULL);