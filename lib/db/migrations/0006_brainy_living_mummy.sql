CREATE TABLE "user_wallets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text NOT NULL,
	"network_id" text NOT NULL,
	"address" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet_address_otp_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text NOT NULL,
	"network_id" text NOT NULL,
	"pending_address" text NOT NULL,
	"code_hash" text NOT NULL,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"request_count" integer DEFAULT 1 NOT NULL,
	"request_window_started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"resend_available_at" timestamp with time zone NOT NULL,
	"cooldown_until" timestamp with time zone,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wallet_address_otp_failed_attempts_nonnegative" CHECK ("wallet_address_otp_challenges"."failed_attempts" >= 0),
	CONSTRAINT "wallet_address_otp_request_count_positive" CHECK ("wallet_address_otp_challenges"."request_count" > 0)
);
--> statement-breakpoint
ALTER TABLE "user_wallets" ADD CONSTRAINT "user_wallets_clerk_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("clerk_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_address_otp_challenges" ADD CONSTRAINT "wallet_address_otp_challenges_clerk_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("clerk_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "user_wallets_owner_network_unique" ON "user_wallets" USING btree ("clerk_user_id","network_id");--> statement-breakpoint
CREATE INDEX "user_wallets_owner_idx" ON "user_wallets" USING btree ("clerk_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_address_otp_owner_network_unique" ON "wallet_address_otp_challenges" USING btree ("clerk_user_id","network_id");--> statement-breakpoint
CREATE INDEX "wallet_address_otp_expiry_idx" ON "wallet_address_otp_challenges" USING btree ("expires_at");