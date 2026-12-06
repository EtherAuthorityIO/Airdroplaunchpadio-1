CREATE TABLE "blog_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	CONSTRAINT "blog_categories_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "blog_media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"uploaded_by" text NOT NULL,
	"object_path" text NOT NULL,
	"name" text NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"width" integer,
	"height" integer,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blog_media_object_path_unique" UNIQUE("object_path")
);
--> statement-breakpoint
CREATE TABLE "blog_post_tags" (
	"post_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	CONSTRAINT "blog_post_tags_post_id_tag_id_pk" PRIMARY KEY("post_id","tag_id")
);
--> statement-breakpoint
CREATE TABLE "blog_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"excerpt" text DEFAULT '' NOT NULL,
	"author_id" text NOT NULL,
	"author_name" text NOT NULL,
	"category_id" uuid,
	"content_html" text DEFAULT '' NOT NULL,
	"content_text" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"is_featured" boolean DEFAULT false NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"banner_media_id" uuid,
	"social_media_id" uuid,
	"banner" jsonb DEFAULT '{"title":"","subtitle":"","align":"left","position":"bottom","imagePosition":"center","textColor":"#ffffff","overlayColor":"#000000","overlayOpacity":0.35}'::jsonb NOT NULL,
	"seo" jsonb DEFAULT '{"title":"","description":"","keywords":"","canonicalUrl":null,"ogTitle":"","ogDescription":""}'::jsonb NOT NULL,
	"scheduled_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"version" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "blog_status_valid" CHECK ("blog_posts"."status" IN ('draft','scheduled','published','unpublished')),
	CONSTRAINT "blog_order_nonnegative" CHECK ("blog_posts"."display_order" >= 0),
	CONSTRAINT "blog_schedule_required" CHECK ("blog_posts"."status" <> 'scheduled' OR "blog_posts"."scheduled_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "blog_publication_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"actor_id" text,
	"action" text NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "blog_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"normalized_name" text NOT NULL,
	CONSTRAINT "blog_tags_normalized_name_unique" UNIQUE("normalized_name")
);
--> statement-breakpoint
CREATE TABLE "blog_views" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "blog_media" ADD CONSTRAINT "blog_media_post_id_blog_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."blog_posts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_media" ADD CONSTRAINT "blog_media_uploaded_by_app_users_clerk_user_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_post_tags" ADD CONSTRAINT "blog_post_tags_post_id_blog_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."blog_posts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_post_tags" ADD CONSTRAINT "blog_post_tags_tag_id_blog_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."blog_tags"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_author_id_app_users_clerk_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_category_id_blog_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."blog_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_banner_media_id_blog_media_id_fk" FOREIGN KEY ("banner_media_id") REFERENCES "public"."blog_media"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_social_media_id_blog_media_id_fk" FOREIGN KEY ("social_media_id") REFERENCES "public"."blog_media"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_publication_events" ADD CONSTRAINT "blog_publication_events_post_id_blog_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."blog_posts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_publication_events" ADD CONSTRAINT "blog_publication_events_actor_id_app_users_clerk_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_views" ADD CONSTRAINT "blog_views_post_id_blog_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."blog_posts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "blog_category_name_unique" ON "blog_categories" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "blog_media_post_idx" ON "blog_media" USING btree ("post_id");--> statement-breakpoint
CREATE UNIQUE INDEX "blog_live_slug_unique" ON "blog_posts" USING btree ("slug") WHERE "blog_posts"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "blog_public_order_idx" ON "blog_posts" USING btree ("status","is_active","is_featured","display_order","published_at");--> statement-breakpoint
CREATE INDEX "blog_category_idx" ON "blog_posts" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "blog_scheduling_idx" ON "blog_posts" USING btree ("scheduled_at") WHERE "blog_posts"."status" = 'scheduled' AND "blog_posts"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "blog_publication_time_idx" ON "blog_publication_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "blog_views_post_time_idx" ON "blog_views" USING btree ("post_id","created_at");