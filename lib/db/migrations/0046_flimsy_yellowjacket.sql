ALTER TABLE "community_voting_vote_permits" DROP CONSTRAINT "community_voting_vote_permits_clerk_user_id_app_users_clerk_user_id_fk";
--> statement-breakpoint
ALTER TABLE "community_voting_vote_submissions" DROP CONSTRAINT "community_voting_vote_submissions_clerk_user_id_app_users_clerk_user_id_fk";
--> statement-breakpoint
ALTER TABLE "community_voting_votes" DROP CONSTRAINT "community_voting_votes_clerk_user_id_app_users_clerk_user_id_fk";
--> statement-breakpoint
ALTER TABLE "community_voting_vote_permits" ALTER COLUMN "clerk_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "community_voting_vote_submissions" ALTER COLUMN "clerk_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "community_voting_votes" ALTER COLUMN "clerk_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "community_voting_vote_permits" ADD CONSTRAINT "community_voting_vote_permits_clerk_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("clerk_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_vote_submissions" ADD CONSTRAINT "community_voting_vote_submissions_clerk_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("clerk_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_votes" ADD CONSTRAINT "community_voting_votes_clerk_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("clerk_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;