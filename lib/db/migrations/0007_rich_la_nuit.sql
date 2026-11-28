CREATE TABLE "campaign_claim_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"clerk_user_id" text NOT NULL,
	"network_id" text NOT NULL,
	"wallet_address" text NOT NULL,
	"wallet_identity" text NOT NULL,
	"attempt_number" smallint NOT NULL,
	"task_snapshot" jsonb NOT NULL,
	"reward_amount" numeric(78, 18) NOT NULL,
	"token_symbol" text NOT NULL,
	"gas_payer" text NOT NULL,
	"status" text DEFAULT 'awaiting_signature' NOT NULL,
	"transaction_hash" text,
	"failure_code" text,
	"failure_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verified_at" timestamp with time zone,
	CONSTRAINT "campaign_claim_attempt_number_valid" CHECK ("campaign_claim_attempts"."attempt_number" BETWEEN 1 AND 2),
	CONSTRAINT "campaign_claim_attempt_status_valid" CHECK ("campaign_claim_attempts"."status" IN ('awaiting_signature', 'submitted', 'verifying', 'verified', 'failed', 'cancelled')),
	CONSTRAINT "campaign_claim_gas_payer_valid" CHECK ("campaign_claim_attempts"."gas_payer" IN ('project_owner', 'user'))
);
--> statement-breakpoint
CREATE TABLE "campaign_claim_task_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attempt_id" uuid NOT NULL,
	"completion_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"reward_amount" numeric(78, 18) NOT NULL,
	"status" text DEFAULT 'reserved' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_claim_task_status_valid" CHECK ("campaign_claim_task_items"."status" IN ('reserved', 'claimed', 'released'))
);
--> statement-breakpoint
ALTER TABLE "campaign_claim_attempts" ADD CONSTRAINT "campaign_claim_attempts_campaign_id_project_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."project_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_claim_attempts" ADD CONSTRAINT "campaign_claim_attempts_clerk_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("clerk_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_claim_task_items" ADD CONSTRAINT "campaign_claim_task_items_attempt_id_campaign_claim_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."campaign_claim_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_claim_task_items" ADD CONSTRAINT "campaign_claim_task_items_completion_id_campaign_task_completions_id_fk" FOREIGN KEY ("completion_id") REFERENCES "public"."campaign_task_completions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_claim_wallet_attempt_unique" ON "campaign_claim_attempts" USING btree ("campaign_id","network_id","wallet_identity","attempt_number");--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_claim_transaction_unique" ON "campaign_claim_attempts" USING btree ("network_id","transaction_hash") WHERE "campaign_claim_attempts"."transaction_hash" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "campaign_claim_user_campaign_idx" ON "campaign_claim_attempts" USING btree ("clerk_user_id","campaign_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_claim_attempt_completion_unique" ON "campaign_claim_task_items" USING btree ("attempt_id","completion_id");--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_claim_completion_active_unique" ON "campaign_claim_task_items" USING btree ("completion_id") WHERE "campaign_claim_task_items"."status" IN ('reserved', 'claimed');--> statement-breakpoint
CREATE INDEX "campaign_claim_task_attempt_idx" ON "campaign_claim_task_items" USING btree ("attempt_id","status");