CREATE TABLE "analytics_tracking_pauses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "analytics_tracking_pauses_started_idx" ON "analytics_tracking_pauses" USING btree ("started_at");