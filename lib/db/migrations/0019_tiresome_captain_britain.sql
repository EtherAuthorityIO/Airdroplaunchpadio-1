CREATE TABLE "discovery_ranking_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mode" text NOT NULL,
	"project_count" integer NOT NULL,
	"order_snapshot" jsonb NOT NULL,
	"weights_snapshot" jsonb NOT NULL,
	"actor_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discovery_ranking_history_mode_valid" CHECK ("discovery_ranking_history"."mode" IN ('manual', 'automatic', 'hybrid')),
	CONSTRAINT "discovery_ranking_history_project_count_nonnegative" CHECK ("discovery_ranking_history"."project_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "project_likes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_views" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD COLUMN "airdrop_type" text;--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD COLUMN "is_pinned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD COLUMN "status_override" text;--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD COLUMN "admin_labels" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "company_name" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "project_images" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "documentation_url" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "is_publicly_visible" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "is_featured" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "is_verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "admin_labels" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "display_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "is_pinned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "project_ranking_mode" text DEFAULT 'automatic' NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "discovery_categories" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "discovery_sections" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "discovery_labels" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "additional_networks" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "ranking_weights" jsonb DEFAULT '{"participants":20,"likes":15,"uniqueVisitors":15,"completedTasks":15,"recentActivity":15,"popularity":10,"verifiedStatus":10}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "discovery_ranking_history" ADD CONSTRAINT "discovery_ranking_history_actor_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_likes" ADD CONSTRAINT "project_likes_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_likes" ADD CONSTRAINT "project_likes_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_views" ADD CONSTRAINT "project_views_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_views" ADD CONSTRAINT "project_views_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "discovery_ranking_history_created_idx" ON "discovery_ranking_history" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "project_likes_project_user_idx" ON "project_likes" USING btree ("project_id","user_id");--> statement-breakpoint
CREATE INDEX "project_likes_created_idx" ON "project_likes" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "project_views_project_user_idx" ON "project_views" USING btree ("project_id","user_id");--> statement-breakpoint
CREATE INDEX "project_views_created_idx" ON "project_views" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "projects_discovery_order_idx" ON "projects" USING btree ("is_pinned","display_order","created_at");--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD CONSTRAINT "project_campaign_airdrop_type_valid" CHECK ("project_campaigns"."airdrop_type" IS NULL OR "project_campaigns"."airdrop_type" IN ('testnet', 'mainnet'));--> statement-breakpoint
ALTER TABLE "project_campaigns" ADD CONSTRAINT "project_campaign_status_override_valid" CHECK ("project_campaigns"."status_override" IS NULL OR "project_campaigns"."status_override" IN ('inactive', 'complete'));--> statement-breakpoint
ALTER TABLE "platform_settings" ADD CONSTRAINT "platform_settings_project_ranking_mode_valid" CHECK ("platform_settings"."project_ranking_mode" IN ('automatic', 'manual', 'hybrid'));