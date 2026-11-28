CREATE TABLE "campaign_referral_rewards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"referred_user_id" text NOT NULL,
	"beneficiary_user_id" text,
	"source_completion_id" uuid NOT NULL,
	"level" smallint NOT NULL,
	"reward_amount" numeric(78, 18) NOT NULL,
	"token_symbol" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_referral_reward_level_valid" CHECK ("campaign_referral_rewards"."level" BETWEEN 1 AND 5),
	CONSTRAINT "campaign_referral_reward_amount_nonnegative" CHECK ("campaign_referral_rewards"."reward_amount" >= 0),
	CONSTRAINT "campaign_referral_reward_status_valid" CHECK ("campaign_referral_rewards"."status" IN ('accrued', 'undistributed')),
	CONSTRAINT "campaign_referral_reward_beneficiary_status_valid" CHECK (
    ("campaign_referral_rewards"."beneficiary_user_id" IS NOT NULL AND "campaign_referral_rewards"."status" = 'accrued')
    OR ("campaign_referral_rewards"."beneficiary_user_id" IS NULL AND "campaign_referral_rewards"."status" = 'undistributed')
  )
);
--> statement-breakpoint
CREATE TABLE "referral_links" (
	"owner_user_id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "referral_relationships" (
	"referred_user_id" text PRIMARY KEY NOT NULL,
	"referrer_user_id" text NOT NULL,
	"referral_code" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "referral_relationship_no_self" CHECK ("referral_relationships"."referred_user_id" <> "referral_relationships"."referrer_user_id")
);
--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD COLUMN "referral_reward_amount" numeric(78, 18) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "campaign_referral_rewards" ADD CONSTRAINT "campaign_referral_rewards_campaign_id_project_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."project_campaigns"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_referral_rewards" ADD CONSTRAINT "campaign_referral_rewards_referred_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("referred_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_referral_rewards" ADD CONSTRAINT "campaign_referral_rewards_beneficiary_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("beneficiary_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_referral_rewards" ADD CONSTRAINT "campaign_referral_rewards_source_completion_id_campaign_task_completions_id_fk" FOREIGN KEY ("source_completion_id") REFERENCES "public"."campaign_task_completions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_links" ADD CONSTRAINT "referral_links_owner_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_relationships" ADD CONSTRAINT "referral_relationships_referred_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("referred_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_relationships" ADD CONSTRAINT "referral_relationships_referrer_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("referrer_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_referral_reward_per_user_level_unique" ON "campaign_referral_rewards" USING btree ("campaign_id","referred_user_id","level");--> statement-breakpoint
CREATE INDEX "campaign_referral_reward_beneficiary_idx" ON "campaign_referral_rewards" USING btree ("beneficiary_user_id","created_at");--> statement-breakpoint
CREATE INDEX "campaign_referral_reward_campaign_idx" ON "campaign_referral_rewards" USING btree ("campaign_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "referral_links_code_unique" ON "referral_links" USING btree ("code");--> statement-breakpoint
CREATE INDEX "referral_relationships_referrer_idx" ON "referral_relationships" USING btree ("referrer_user_id","created_at");