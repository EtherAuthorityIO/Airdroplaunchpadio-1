CREATE TABLE "running_news_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"url" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "running_news_title_not_blank" CHECK (length(trim("running_news_items"."title")) > 0),
	CONSTRAINT "running_news_display_order_nonnegative" CHECK ("running_news_items"."display_order" >= 0),
	CONSTRAINT "running_news_url_not_blank" CHECK ("running_news_items"."url" IS NULL OR length(trim("running_news_items"."url")) > 0)
);
--> statement-breakpoint
ALTER TABLE "running_news_items" ADD CONSTRAINT "running_news_items_created_by_app_users_clerk_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "running_news_active_order_idx" ON "running_news_items" USING btree ("is_active","display_order","created_at");