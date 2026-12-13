ALTER TABLE "project_payments" ADD COLUMN "plan_name_snapshot" text;--> statement-breakpoint
ALTER TABLE "project_payments" ADD COLUMN "payment_method_label_snapshot" text;--> statement-breakpoint
ALTER TABLE "project_payments" ADD COLUMN "asset_type" text;--> statement-breakpoint
ALTER TABLE "project_payments" ADD COLUMN "token_contract_address" text;--> statement-breakpoint
ALTER TABLE "project_payments" ADD COLUMN "token_decimals" integer;--> statement-breakpoint
UPDATE "project_payments" AS payment
SET "plan_name_snapshot" = plan."name",
	"payment_method_label_snapshot" = method."label",
	"asset_type" = method."asset_type",
	"token_contract_address" = method."token_contract_address",
	"token_decimals" = method."token_decimals"
FROM "project_pricing_plans" AS plan, "project_payment_methods" AS method
WHERE payment."plan_number" = plan."plan_number"
	AND payment."payment_method_id" = method."id";--> statement-breakpoint
ALTER TABLE "project_payments" ALTER COLUMN "plan_name_snapshot" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "project_payments" ALTER COLUMN "payment_method_label_snapshot" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "project_payments" ALTER COLUMN "asset_type" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "project_payments" ALTER COLUMN "token_decimals" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "project_payments" ALTER COLUMN "token_decimals" SET DEFAULT 18;--> statement-breakpoint
ALTER TABLE "project_payments" ADD CONSTRAINT "project_payment_asset_type_valid" CHECK ("project_payments"."asset_type" IN ('native', 'token'));--> statement-breakpoint
ALTER TABLE "project_payments" ADD CONSTRAINT "project_payment_decimals_valid" CHECK ("project_payments"."token_decimals" BETWEEN 0 AND 36);