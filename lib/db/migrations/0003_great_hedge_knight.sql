CREATE TABLE "project_campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"owner_user_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"network" text NOT NULL,
	"token_symbol" text NOT NULL,
	"tasks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"referral_reward_details" text,
	"token_distribution_details" text NOT NULL,
	"gas_payer" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"is_enabled" boolean DEFAULT false NOT NULL,
	"is_locked" boolean DEFAULT false NOT NULL,
	"review_reason" text,
	"published_snapshot" jsonb,
	"submitted_at" timestamp with time zone,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_campaign_status_valid" CHECK ("project_campaigns"."status" IN ('draft', 'review_pending', 'approved', 'rejected')),
	CONSTRAINT "project_campaign_gas_payer_valid" CHECK ("project_campaigns"."gas_payer" IN ('project_owner', 'user'))
);
--> statement-breakpoint
CREATE TABLE "project_owner_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"applicant_user_id" text NOT NULL,
	"message" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"review_reason" text,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_owner_request_status_valid" CHECK ("project_owner_requests"."status" IN ('pending', 'approved', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"logo_path" text,
	"banner_path" text,
	"token_name" text NOT NULL,
	"token_symbol" text NOT NULL,
	"token_details" text NOT NULL,
	"token_contract_address" text NOT NULL,
	"network" text NOT NULL,
	"smart_contract_details" text NOT NULL,
	"website" text NOT NULL,
	"social_links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"additional_information" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"is_enabled" boolean DEFAULT false NOT NULL,
	"is_locked" boolean DEFAULT false NOT NULL,
	"review_reason" text,
	"published_snapshot" jsonb,
	"version" integer DEFAULT 1 NOT NULL,
	"approved_version" integer DEFAULT 0 NOT NULL,
	"submitted_at" timestamp with time zone,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_status_valid" CHECK ("projects"."status" IN ('draft', 'review_pending', 'approved', 'rejected')),
	CONSTRAINT "project_versions_valid" CHECK ("projects"."version" > 0 AND "projects"."approved_version" >= 0 AND "projects"."approved_version" <= "projects"."version")
);
--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD CONSTRAINT "project_campaigns_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD CONSTRAINT "project_campaigns_owner_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD CONSTRAINT "project_campaigns_reviewed_by_app_users_clerk_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_owner_requests" ADD CONSTRAINT "project_owner_requests_applicant_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("applicant_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_owner_requests" ADD CONSTRAINT "project_owner_requests_reviewed_by_app_users_clerk_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_owner_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_reviewed_by_app_users_clerk_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_campaigns_project_idx" ON "project_campaigns" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "project_campaigns_owner_idx" ON "project_campaigns" USING btree ("owner_user_id","created_at");--> statement-breakpoint
CREATE INDEX "project_campaigns_public_idx" ON "project_campaigns" USING btree ("is_enabled","is_locked","status","starts_at","ends_at");--> statement-breakpoint
CREATE UNIQUE INDEX "project_owner_request_one_pending_idx" ON "project_owner_requests" USING btree ("applicant_user_id") WHERE "project_owner_requests"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "project_owner_requests_created_idx" ON "project_owner_requests" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "projects_owner_updated_idx" ON "projects" USING btree ("owner_user_id","updated_at");--> statement-breakpoint
CREATE INDEX "projects_public_idx" ON "projects" USING btree ("is_enabled","is_locked","status");