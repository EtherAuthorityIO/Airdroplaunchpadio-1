CREATE TABLE "project_payment_audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_id" uuid NOT NULL,
	"actor_user_id" text,
	"action" text NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_payment_audit_action_valid" CHECK ("project_payment_audit_events"."action" IN ('payment_submitted', 'chain_verified', 'manual_verified', 'payment_rejected', 'verification_unavailable'))
);
--> statement-breakpoint
CREATE TABLE "project_payment_methods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"label" text NOT NULL,
	"network_id" text NOT NULL,
	"currency_symbol" text NOT NULL,
	"asset_type" text DEFAULT 'native' NOT NULL,
	"token_contract_address" text,
	"token_decimals" integer DEFAULT 18 NOT NULL,
	"receiving_address" text NOT NULL,
	"instructions" text,
	"is_active" boolean DEFAULT false NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_payment_method_asset_type_valid" CHECK ("project_payment_methods"."asset_type" IN ('native', 'token')),
	CONSTRAINT "project_payment_method_decimals_valid" CHECK ("project_payment_methods"."token_decimals" BETWEEN 0 AND 36),
	CONSTRAINT "project_payment_method_token_address_valid" CHECK (("project_payment_methods"."asset_type" = 'native' AND "project_payment_methods"."token_contract_address" IS NULL) OR ("project_payment_methods"."asset_type" = 'token' AND "project_payment_methods"."token_contract_address" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "project_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"receipt_number" text NOT NULL,
	"project_id" uuid NOT NULL,
	"owner_user_id" text NOT NULL,
	"plan_number" integer NOT NULL,
	"payment_method_id" uuid NOT NULL,
	"usd_amount" numeric(12, 2) NOT NULL,
	"token_amount" numeric(78, 36) NOT NULL,
	"network_id" text NOT NULL,
	"currency_symbol" text NOT NULL,
	"receiving_address" text NOT NULL,
	"transaction_hash" text NOT NULL,
	"normalized_transaction_hash" text NOT NULL,
	"proof_object_path" text,
	"status" text DEFAULT 'submitted' NOT NULL,
	"verification_type" text,
	"verification_details" jsonb,
	"verified_by" text,
	"verification_reason" text,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"verified_at" timestamp with time zone,
	CONSTRAINT "project_payment_status_valid" CHECK ("project_payments"."status" IN ('submitted', 'confirmed', 'rejected', 'manual_review')),
	CONSTRAINT "project_payment_verification_type_valid" CHECK ("project_payments"."verification_type" IS NULL OR "project_payments"."verification_type" IN ('chain', 'manual')),
	CONSTRAINT "project_payment_amounts_positive" CHECK ("project_payments"."usd_amount" > 0 AND "project_payments"."token_amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "project_plan_payment_amounts" (
	"plan_number" integer NOT NULL,
	"payment_method_id" uuid NOT NULL,
	"token_amount" numeric(78, 36) NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_plan_payment_amount_positive" CHECK ("project_plan_payment_amounts"."token_amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "project_pricing_plans" (
	"plan_number" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"price_usd" numeric(12, 2),
	"is_active" boolean DEFAULT false NOT NULL,
	"display_order" integer NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_pricing_plan_number_valid" CHECK ("project_pricing_plans"."plan_number" BETWEEN 1 AND 6),
	CONSTRAINT "project_pricing_plan_price_valid" CHECK ("project_pricing_plans"."price_usd" IS NULL OR "project_pricing_plans"."price_usd" > 0),
	CONSTRAINT "project_pricing_plan_active_price_required" CHECK (NOT "project_pricing_plans"."is_active" OR "project_pricing_plans"."price_usd" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "payment_exempt" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "payment_exempt" SET DEFAULT false;--> statement-breakpoint
INSERT INTO "project_pricing_plans" ("plan_number", "name", "description", "price_usd", "is_active", "display_order")
VALUES
	(1, 'Plan 1', NULL, NULL, false, 1),
	(2, 'Plan 2', NULL, NULL, false, 2),
	(3, 'Plan 3', NULL, NULL, false, 3),
	(4, 'Plan 4', NULL, NULL, false, 4),
	(5, 'Plan 5', NULL, NULL, false, 5),
	(6, 'Plan 6', NULL, NULL, false, 6);--> statement-breakpoint
ALTER TABLE "project_payment_audit_events" ADD CONSTRAINT "project_payment_audit_events_payment_id_project_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."project_payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_payment_audit_events" ADD CONSTRAINT "project_payment_audit_events_actor_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_payment_methods" ADD CONSTRAINT "project_payment_methods_updated_by_app_users_clerk_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_payments" ADD CONSTRAINT "project_payments_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_payments" ADD CONSTRAINT "project_payments_owner_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_payments" ADD CONSTRAINT "project_payments_plan_number_project_pricing_plans_plan_number_fk" FOREIGN KEY ("plan_number") REFERENCES "public"."project_pricing_plans"("plan_number") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_payments" ADD CONSTRAINT "project_payments_payment_method_id_project_payment_methods_id_fk" FOREIGN KEY ("payment_method_id") REFERENCES "public"."project_payment_methods"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_payments" ADD CONSTRAINT "project_payments_verified_by_app_users_clerk_user_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_plan_payment_amounts" ADD CONSTRAINT "project_plan_payment_amounts_plan_number_project_pricing_plans_plan_number_fk" FOREIGN KEY ("plan_number") REFERENCES "public"."project_pricing_plans"("plan_number") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_plan_payment_amounts" ADD CONSTRAINT "project_plan_payment_amounts_payment_method_id_project_payment_methods_id_fk" FOREIGN KEY ("payment_method_id") REFERENCES "public"."project_payment_methods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_plan_payment_amounts" ADD CONSTRAINT "project_plan_payment_amounts_updated_by_app_users_clerk_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_pricing_plans" ADD CONSTRAINT "project_pricing_plans_updated_by_app_users_clerk_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_payment_audit_payment_created_idx" ON "project_payment_audit_events" USING btree ("payment_id","created_at");--> statement-breakpoint
CREATE INDEX "project_payment_methods_active_network_idx" ON "project_payment_methods" USING btree ("is_active","network_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_payments_receipt_unique" ON "project_payments" USING btree ("receipt_number");--> statement-breakpoint
CREATE UNIQUE INDEX "project_payments_network_hash_unique" ON "project_payments" USING btree ("network_id","normalized_transaction_hash");--> statement-breakpoint
CREATE INDEX "project_payments_owner_submitted_idx" ON "project_payments" USING btree ("owner_user_id","submitted_at");--> statement-breakpoint
CREATE INDEX "project_payments_project_submitted_idx" ON "project_payments" USING btree ("project_id","submitted_at");--> statement-breakpoint
CREATE INDEX "project_payments_status_submitted_idx" ON "project_payments" USING btree ("status","submitted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "project_plan_payment_amounts_plan_method_unique" ON "project_plan_payment_amounts" USING btree ("plan_number","payment_method_id");--> statement-breakpoint
CREATE INDEX "project_pricing_plans_active_order_idx" ON "project_pricing_plans" USING btree ("is_active","display_order");