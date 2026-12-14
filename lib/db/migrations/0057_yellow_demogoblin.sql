CREATE TABLE "community_voting_admin_work_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" text DEFAULT 'campaign_closed' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"closed_at" timestamp with time zone NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" text,
	"resolution_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_voting_admin_work_kind_valid" CHECK ("community_voting_admin_work_items"."kind" = 'campaign_closed'),
	CONSTRAINT "community_voting_admin_work_status_valid" CHECK ("community_voting_admin_work_items"."status" IN ('pending', 'in_review', 'resolved')),
	CONSTRAINT "community_voting_admin_work_resolution_valid" CHECK (("community_voting_admin_work_items"."status" = 'resolved') = ("community_voting_admin_work_items"."resolved_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "community_voting_gas_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"owner_user_id" text NOT NULL,
	"wallet_address" text NOT NULL,
	"wallet_identity" text NOT NULL,
	"current_balance_wei" text DEFAULT '0' NOT NULL,
	"balance_status" text DEFAULT 'unknown' NOT NULL,
	"last_checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_voting_gas_balance_valid" CHECK ("community_voting_gas_accounts"."current_balance_wei" ~ '^[0-9]+$'),
	CONSTRAINT "community_voting_gas_balance_status_valid" CHECK ("community_voting_gas_accounts"."balance_status" IN ('unknown', 'funded', 'empty', 'read_failed'))
);
--> statement-breakpoint
CREATE TABLE "community_voting_gas_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"transaction_hash" text NOT NULL,
	"kind" text NOT NULL,
	"wallet_address" text NOT NULL,
	"native_amount_wei" text DEFAULT '0' NOT NULL,
	"gas_used" bigint,
	"effective_gas_price_wei" text,
	"block_number" bigint NOT NULL,
	"block_hash" text NOT NULL,
	"confirmed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_voting_gas_transaction_kind_valid" CHECK ("community_voting_gas_transactions"."kind" IN ('top_up', 'vote')),
	CONSTRAINT "community_voting_gas_transaction_amount_valid" CHECK ("community_voting_gas_transactions"."native_amount_wei" ~ '^[0-9]+$')
);
--> statement-breakpoint
ALTER TABLE "community_voting_campaigns" ADD COLUMN "closure_reason" text;--> statement-breakpoint
ALTER TABLE "community_voting_votes" ADD COLUMN "reward_token_address" text;--> statement-breakpoint
ALTER TABLE "community_voting_votes" ADD COLUMN "reward_amount_raw" text;--> statement-breakpoint
ALTER TABLE "community_voting_votes" ADD COLUMN "gas_payer_address" text;--> statement-breakpoint
ALTER TABLE "community_voting_votes" ADD COLUMN "gas_used" bigint;--> statement-breakpoint
ALTER TABLE "community_voting_votes" ADD COLUMN "effective_gas_price_wei" text;--> statement-breakpoint
ALTER TABLE "community_voting_wallet_challenges" ADD COLUMN "purpose" text DEFAULT 'vote' NOT NULL;--> statement-breakpoint
ALTER TABLE "community_voting_wallet_challenges" ADD COLUMN "campaign_id" uuid;--> statement-breakpoint
ALTER TABLE "community_voting_admin_work_items" ADD CONSTRAINT "community_voting_admin_work_items_campaign_id_community_voting_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."community_voting_campaigns"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_admin_work_items" ADD CONSTRAINT "community_voting_admin_work_items_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_admin_work_items" ADD CONSTRAINT "community_voting_admin_work_items_resolved_by_app_users_clerk_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_gas_accounts" ADD CONSTRAINT "community_voting_gas_accounts_campaign_id_community_voting_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."community_voting_campaigns"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_gas_accounts" ADD CONSTRAINT "community_voting_gas_accounts_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_gas_accounts" ADD CONSTRAINT "community_voting_gas_accounts_owner_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_gas_transactions" ADD CONSTRAINT "community_voting_gas_transactions_campaign_id_community_voting_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."community_voting_campaigns"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_gas_transactions" ADD CONSTRAINT "community_voting_gas_transactions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_voting_admin_work_campaign_kind_unique" ON "community_voting_admin_work_items" USING btree ("campaign_id","kind");--> statement-breakpoint
CREATE INDEX "community_voting_admin_work_queue_idx" ON "community_voting_admin_work_items" USING btree ("status","closed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "community_voting_gas_account_campaign_unique" ON "community_voting_gas_accounts" USING btree ("campaign_id");--> statement-breakpoint
CREATE UNIQUE INDEX "community_voting_gas_account_wallet_unique" ON "community_voting_gas_accounts" USING btree ("wallet_identity");--> statement-breakpoint
CREATE INDEX "community_voting_gas_account_project_idx" ON "community_voting_gas_accounts" USING btree ("project_id","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "community_voting_gas_transaction_hash_unique" ON "community_voting_gas_transactions" USING btree ("transaction_hash");--> statement-breakpoint
CREATE INDEX "community_voting_gas_transaction_campaign_idx" ON "community_voting_gas_transactions" USING btree ("campaign_id","confirmed_at");--> statement-breakpoint
ALTER TABLE "community_voting_wallet_challenges" ADD CONSTRAINT "community_voting_wallet_challenges_campaign_id_community_voting_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."community_voting_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_voting_campaigns" ADD CONSTRAINT "community_voting_campaign_closure_reason_valid" CHECK ("community_voting_campaigns"."closure_reason" IS NULL OR "community_voting_campaigns"."closure_reason" IN ('duration_elapsed', 'reward_pool_exhausted', 'underfunded', 'admin_paused'));--> statement-breakpoint
ALTER TABLE "community_voting_wallet_challenges" ADD CONSTRAINT "community_voting_wallet_challenge_purpose_valid" CHECK ("community_voting_wallet_challenges"."purpose" IN ('vote', 'gas_account'));