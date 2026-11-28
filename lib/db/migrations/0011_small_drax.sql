CREATE TABLE "campaign_funding_monitor" (
	"campaign_id" uuid PRIMARY KEY NOT NULL,
	"total_deposited_tokens" numeric(78, 18),
	"total_allocated_tokens" numeric(78, 18) DEFAULT '0' NOT NULL,
	"total_distributed_tokens" numeric(78, 18) DEFAULT '0' NOT NULL,
	"current_contract_token_balance" numeric(78, 18),
	"reserved_token_balance" numeric(78, 18) DEFAULT '0' NOT NULL,
	"remaining_token_balance" numeric(78, 18),
	"estimated_remaining_participants" numeric(78, 0),
	"balance_status" text DEFAULT 'not_configured' NOT NULL,
	"gas_funding_status" text DEFAULT 'not_applicable' NOT NULL,
	"last_alert_balance_status" text DEFAULT 'none' NOT NULL,
	"gas_alert_active" boolean DEFAULT false NOT NULL,
	"last_checked_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_funding_monitor_balance_status_valid" CHECK ("campaign_funding_monitor"."balance_status" IN ('not_configured', 'connected', 'low', 'exhausted', 'read_failed')),
	CONSTRAINT "campaign_funding_monitor_gas_status_valid" CHECK ("campaign_funding_monitor"."gas_funding_status" IN ('not_applicable', 'unknown', 'sufficient', 'required')),
	CONSTRAINT "campaign_funding_monitor_alert_status_valid" CHECK ("campaign_funding_monitor"."last_alert_balance_status" IN ('none', 'low', 'exhausted'))
);
--> statement-breakpoint
ALTER TABLE "campaign_funding_monitor" ADD CONSTRAINT "campaign_funding_monitor_campaign_id_project_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."project_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_funding_monitor_status_idx" ON "campaign_funding_monitor" USING btree ("balance_status","updated_at");