CREATE TABLE "project_status_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"previous_status" text,
	"next_status" text NOT NULL,
	"reason" text,
	"actor_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_status_history_next_valid" CHECK ("project_status_history"."next_status" IN ('upcoming', 'running', 'inactive', 'completed', 'deleted')),
	CONSTRAINT "project_status_history_previous_valid" CHECK ("project_status_history"."previous_status" IS NULL OR "project_status_history"."previous_status" IN ('upcoming', 'running', 'inactive', 'completed'))
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "owner_representative_name" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "owner_contact_email" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "owner_telegram_handle" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "project_status_override" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "inactive_reason" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "project_status_history" ADD CONSTRAINT "project_status_history_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_status_history" ADD CONSTRAINT "project_status_history_actor_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_status_history_project_created_idx" ON "project_status_history" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "projects_not_deleted_idx" ON "projects" USING btree ("deleted_at");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "project_status_override_valid" CHECK ("projects"."project_status_override" IS NULL OR "projects"."project_status_override" IN ('upcoming', 'running', 'inactive', 'completed'));--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "project_inactive_reason_valid" CHECK ("projects"."project_status_override" <> 'inactive' OR ("projects"."inactive_reason" IS NOT NULL AND char_length(trim("projects"."inactive_reason")) > 0));--> statement-breakpoint
WITH approved_project_ranks AS (
  SELECT id, row_number() OVER (ORDER BY updated_at ASC, id ASC) AS rank
  FROM projects
  WHERE status = 'approved' AND deleted_at IS NULL AND display_order = 0
)
UPDATE projects AS project
SET display_order = ranks.rank
FROM approved_project_ranks AS ranks
WHERE project.id = ranks.id;