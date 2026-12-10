CREATE TABLE "community_voting_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid,
	"actor_user_id" text,
	"action" text NOT NULL,
	"reason" text,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "community_voting_campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"owner_user_id" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"reward_campaign_id" uuid,
	"minimum_participation" integer,
	"positive_vote_target" integer DEFAULT 10000 NOT NULL,
	"is_enabled" boolean DEFAULT false NOT NULL,
	"is_publicly_visible" boolean DEFAULT false NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"review_reason" text,
	"submitted_at" timestamp with time zone,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_voting_campaign_status_valid" CHECK ("community_voting_campaigns"."status" IN ('draft', 'review_pending', 'changes_requested', 'approved', 'rejected')),
	CONSTRAINT "community_voting_campaign_window_valid" CHECK ("community_voting_campaigns"."starts_at" IS NULL OR "community_voting_campaigns"."ends_at" IS NULL OR "community_voting_campaigns"."ends_at" > "community_voting_campaigns"."starts_at"),
	CONSTRAINT "community_voting_campaign_minimum_positive" CHECK ("community_voting_campaigns"."minimum_participation" IS NULL OR "community_voting_campaigns"."minimum_participation" > 0),
	CONSTRAINT "community_voting_campaign_target_positive" CHECK ("community_voting_campaigns"."positive_vote_target" > 0),
	CONSTRAINT "community_voting_campaign_display_order_nonnegative" CHECK ("community_voting_campaigns"."display_order" >= 0)
);
--> statement-breakpoint
CREATE TABLE "community_voting_settings" (
	"id" text PRIMARY KEY DEFAULT 'primary' NOT NULL,
	"contract_address" text,
	"authorizer_address" text,
	"first_block" bigint,
	"last_indexed_block" bigint DEFAULT 0 NOT NULL,
	"is_enabled" boolean DEFAULT false NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_voting_settings_singleton" CHECK ("community_voting_settings"."id" = 'primary'),
	CONSTRAINT "community_voting_settings_first_block_nonnegative" CHECK ("community_voting_settings"."first_block" IS NULL OR "community_voting_settings"."first_block" >= 0),
	CONSTRAINT "community_voting_settings_last_block_nonnegative" CHECK ("community_voting_settings"."last_indexed_block" >= 0)
);
--> statement-breakpoint
CREATE TABLE "community_voting_vote_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"clerk_user_id" text NOT NULL,
	"wallet_address" text NOT NULL,
	"wallet_identity" text NOT NULL,
	"choice" text NOT NULL,
	"transaction_hash" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"failure_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"confirmed_at" timestamp with time zone,
	CONSTRAINT "community_voting_vote_submission_choice_valid" CHECK ("community_voting_vote_submissions"."choice" IN ('yes', 'no')),
	CONSTRAINT "community_voting_vote_submission_status_valid" CHECK ("community_voting_vote_submissions"."status" IN ('pending', 'confirmed', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "community_voting_votes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"clerk_user_id" text NOT NULL,
	"wallet_address" text NOT NULL,
	"wallet_identity" text NOT NULL,
	"choice" text NOT NULL,
	"transaction_hash" text NOT NULL,
	"log_index" integer NOT NULL,
	"block_number" bigint NOT NULL,
	"block_hash" text NOT NULL,
	"confirmed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_voting_vote_choice_valid" CHECK ("community_voting_votes"."choice" IN ('yes', 'no'))
);
--> statement-breakpoint
CREATE TABLE "community_voting_wallet_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text NOT NULL,
	"wallet_address" text NOT NULL,
	"message" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "community_voting_wallet_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text NOT NULL,
	"wallet_address" text NOT NULL,
	"wallet_identity" text NOT NULL,
	"verified_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "community_voting_audit_logs" ADD CONSTRAINT "community_voting_audit_logs_campaign_id_community_voting_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."community_voting_campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_audit_logs" ADD CONSTRAINT "community_voting_audit_logs_actor_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_campaigns" ADD CONSTRAINT "community_voting_campaigns_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_campaigns" ADD CONSTRAINT "community_voting_campaigns_owner_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_campaigns" ADD CONSTRAINT "community_voting_campaigns_reward_campaign_id_project_campaigns_id_fk" FOREIGN KEY ("reward_campaign_id") REFERENCES "public"."project_campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_campaigns" ADD CONSTRAINT "community_voting_campaigns_reviewed_by_app_users_clerk_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_settings" ADD CONSTRAINT "community_voting_settings_updated_by_app_users_clerk_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_vote_submissions" ADD CONSTRAINT "community_voting_vote_submissions_campaign_id_community_voting_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."community_voting_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_vote_submissions" ADD CONSTRAINT "community_voting_vote_submissions_clerk_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("clerk_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_votes" ADD CONSTRAINT "community_voting_votes_campaign_id_community_voting_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."community_voting_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_votes" ADD CONSTRAINT "community_voting_votes_clerk_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("clerk_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_wallet_challenges" ADD CONSTRAINT "community_voting_wallet_challenges_clerk_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("clerk_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_wallet_links" ADD CONSTRAINT "community_voting_wallet_links_clerk_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("clerk_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_voting_audit_campaign_idx" ON "community_voting_audit_logs" USING btree ("campaign_id","created_at");--> statement-breakpoint
CREATE INDEX "community_voting_audit_actor_idx" ON "community_voting_audit_logs" USING btree ("actor_user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "community_voting_campaign_project_unique" ON "community_voting_campaigns" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "community_voting_campaign_public_idx" ON "community_voting_campaigns" USING btree ("is_publicly_visible","is_enabled","status","starts_at","ends_at");--> statement-breakpoint
CREATE INDEX "community_voting_campaign_owner_idx" ON "community_voting_campaigns" USING btree ("owner_user_id","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "community_voting_vote_submission_transaction_unique" ON "community_voting_vote_submissions" USING btree ("transaction_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "community_voting_vote_submission_active_user_unique" ON "community_voting_vote_submissions" USING btree ("campaign_id","clerk_user_id") WHERE "community_voting_vote_submissions"."status" IN ('pending', 'confirmed');--> statement-breakpoint
CREATE UNIQUE INDEX "community_voting_vote_submission_active_wallet_unique" ON "community_voting_vote_submissions" USING btree ("campaign_id","wallet_identity") WHERE "community_voting_vote_submissions"."status" IN ('pending', 'confirmed');--> statement-breakpoint
CREATE INDEX "community_voting_vote_submission_campaign_idx" ON "community_voting_vote_submissions" USING btree ("campaign_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "community_voting_vote_campaign_user_unique" ON "community_voting_votes" USING btree ("campaign_id","clerk_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "community_voting_vote_campaign_wallet_unique" ON "community_voting_votes" USING btree ("campaign_id","wallet_identity");--> statement-breakpoint
CREATE UNIQUE INDEX "community_voting_vote_chain_log_unique" ON "community_voting_votes" USING btree ("transaction_hash","log_index");--> statement-breakpoint
CREATE INDEX "community_voting_vote_campaign_choice_idx" ON "community_voting_votes" USING btree ("campaign_id","choice","block_number");--> statement-breakpoint
CREATE INDEX "community_voting_vote_user_history_idx" ON "community_voting_votes" USING btree ("clerk_user_id","confirmed_at");--> statement-breakpoint
CREATE INDEX "community_voting_wallet_challenge_user_idx" ON "community_voting_wallet_challenges" USING btree ("clerk_user_id","created_at");--> statement-breakpoint
CREATE INDEX "community_voting_wallet_challenge_expiry_idx" ON "community_voting_wallet_challenges" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "community_voting_wallet_link_user_unique" ON "community_voting_wallet_links" USING btree ("clerk_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "community_voting_wallet_link_identity_unique" ON "community_voting_wallet_links" USING btree ("wallet_identity");--> statement-breakpoint
CREATE INDEX "community_voting_wallet_link_verified_idx" ON "community_voting_wallet_links" USING btree ("verified_at");--> statement-breakpoint
INSERT INTO community_voting_campaigns (project_id, owner_user_id)
SELECT id, owner_user_id FROM projects
ON CONFLICT (project_id) DO NOTHING;--> statement-breakpoint
INSERT INTO community_voting_settings (id) VALUES ('primary')
ON CONFLICT (id) DO NOTHING;