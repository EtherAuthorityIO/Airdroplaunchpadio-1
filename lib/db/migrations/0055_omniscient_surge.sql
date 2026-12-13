CREATE TABLE "project_revision_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"actor_user_id" text,
	"version" integer NOT NULL,
	"reason" text,
	"before_snapshot" jsonb NOT NULL,
	"after_snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_revision_history_version_valid" CHECK ("project_revision_history"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "website" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD COLUMN "timezone" text;--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD COLUMN "campaign_instructions" text;--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD COLUMN "eligibility_conditions" text;--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD COLUMN "participation_limit" integer;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "company_registration_country" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "company_registration_number" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "company_website" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "company_profile" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "project_type" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "project_launch_info" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "about_project" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "project_vision" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "project_mission" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "problem_being_solved" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "project_solution" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "main_features" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "product_utility" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "ecosystem_information" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "development_stage" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "target_audience" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "token_logo_path" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "token_total_supply" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "token_utility" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "token_distribution" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "token_launch_info" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "review_stage" text DEFAULT 'submitted' NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "project_document_max_bytes" integer DEFAULT 20971520 NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "project_required_documents" jsonb DEFAULT '["whitepaper"]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "project_revision_history" ADD CONSTRAINT "project_revision_history_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_revision_history" ADD CONSTRAINT "project_revision_history_actor_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_revision_history_project_created_idx" ON "project_revision_history" USING btree ("project_id","created_at");--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD CONSTRAINT "project_campaign_participation_limit_valid" CHECK ("project_campaigns"."participation_limit" IS NULL OR "project_campaigns"."participation_limit" > 0);--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "project_review_stage_valid" CHECK ("projects"."review_stage" IN ('submitted', 'under_verification'));--> statement-breakpoint
ALTER TABLE "platform_settings" ADD CONSTRAINT "platform_settings_project_document_size_valid" CHECK ("platform_settings"."project_document_max_bytes" BETWEEN 1048576 AND 104857600);