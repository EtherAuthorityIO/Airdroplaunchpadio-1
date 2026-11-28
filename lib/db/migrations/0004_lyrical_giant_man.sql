CREATE TABLE "campaign_task_completions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"user_clerk_id" text NOT NULL,
	"task_id" uuid NOT NULL,
	"completed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "campaign_task_completions" ADD CONSTRAINT "campaign_task_completions_campaign_id_project_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."project_campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_task_completions" ADD CONSTRAINT "campaign_task_completions_user_clerk_id_app_users_clerk_user_id_fk" FOREIGN KEY ("user_clerk_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_task_completions_user_campaign_task_unique" ON "campaign_task_completions" USING btree ("user_clerk_id","campaign_id","task_id");--> statement-breakpoint
CREATE INDEX "campaign_task_completions_campaign_idx" ON "campaign_task_completions" USING btree ("campaign_id","completed_at");--> statement-breakpoint
UPDATE "project_campaigns" AS campaign
SET "tasks" = COALESCE((
  SELECT jsonb_agg(
    CASE WHEN jsonb_typeof(task.value) = 'object' THEN
      jsonb_set(
        jsonb_set(
          task.value,
          '{id}',
          CASE
            WHEN task.value->>'id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
              THEN task.value->'id'
            ELSE to_jsonb(gen_random_uuid()::text)
          END,
          true
        ),
        '{url}',
        COALESCE(task.value->'url', 'null'::jsonb),
        true
      )
    ELSE task.value END
    ORDER BY task.ordinality
  )
  FROM jsonb_array_elements(COALESCE(campaign."tasks", '[]'::jsonb)) WITH ORDINALITY AS task(value, ordinality)
), '[]'::jsonb)
WHERE jsonb_typeof(campaign."tasks") = 'array';--> statement-breakpoint
UPDATE "project_campaigns" AS campaign
SET "published_snapshot" = jsonb_set(
  campaign."published_snapshot",
  '{tasks}',
  COALESCE((
    WITH snapshot_tasks AS (
      SELECT
        task.value,
        task.ordinality,
        row_number() OVER (
          PARTITION BY jsonb_set(task.value, '{url}', COALESCE(task.value->'url', 'null'::jsonb), true) - 'id'
          ORDER BY task.ordinality
        ) AS occurrence
      FROM jsonb_array_elements(COALESCE(campaign."published_snapshot"->'tasks', '[]'::jsonb))
        WITH ORDINALITY AS task(value, ordinality)
    ),
    configured_tasks AS (
      SELECT
        task.value,
        row_number() OVER (
          PARTITION BY task.value - 'id'
          ORDER BY task.ordinality
        ) AS occurrence
      FROM jsonb_array_elements(COALESCE(campaign."tasks", '[]'::jsonb))
        WITH ORDINALITY AS task(value, ordinality)
    )
    SELECT jsonb_agg(
      CASE WHEN jsonb_typeof(snapshot_task.value) = 'object' THEN
        jsonb_set(
          jsonb_set(
            snapshot_task.value,
            '{id}',
            COALESCE(
              configured_task.value->'id',
              CASE
                WHEN snapshot_task.value->>'id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
                  THEN snapshot_task.value->'id'
                ELSE to_jsonb(gen_random_uuid()::text)
              END
            ),
            true
          ),
          '{url}',
          COALESCE(snapshot_task.value->'url', 'null'::jsonb),
          true
        )
      ELSE snapshot_task.value END
      ORDER BY snapshot_task.ordinality
    )
    FROM snapshot_tasks AS snapshot_task
    LEFT JOIN configured_tasks AS configured_task
      ON (configured_task.value - 'id') = (
        jsonb_set(snapshot_task.value, '{url}', COALESCE(snapshot_task.value->'url', 'null'::jsonb), true) - 'id'
      )
      AND configured_task.occurrence = snapshot_task.occurrence
  ), '[]'::jsonb),
  true
)
WHERE campaign."published_snapshot" IS NOT NULL
  AND jsonb_typeof(campaign."published_snapshot"->'tasks') = 'array';