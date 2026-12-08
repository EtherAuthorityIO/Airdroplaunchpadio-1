ALTER TABLE "projects" ALTER COLUMN "token_contract_address" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "token_deployed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "projects" SET "token_deployed" = true WHERE NULLIF(BTRIM("token_contract_address"), '') IS NOT NULL;