CREATE TABLE "community_voting_vote_permits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"clerk_user_id" text NOT NULL,
	"wallet_identity" text NOT NULL,
	"choice" text NOT NULL,
	"deadline" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_voting_vote_permit_choice_valid" CHECK ("community_voting_vote_permits"."choice" IN ('yes', 'no'))
);
--> statement-breakpoint
ALTER TABLE "community_voting_vote_permits" ADD CONSTRAINT "community_voting_vote_permits_campaign_id_community_voting_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."community_voting_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_vote_permits" ADD CONSTRAINT "community_voting_vote_permits_clerk_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("clerk_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_voting_vote_permit_user_idx" ON "community_voting_vote_permits" USING btree ("campaign_id","clerk_user_id","deadline");