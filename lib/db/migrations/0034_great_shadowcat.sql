CREATE TABLE "official_information" (
	"id" text PRIMARY KEY DEFAULT 'primary' NOT NULL,
	"roadmap_title" text DEFAULT '' NOT NULL,
	"roadmap_file_name" text,
	"roadmap_object_path" text,
	"roadmap_is_active" boolean DEFAULT false NOT NULL,
	"token_details_html" text DEFAULT '' NOT NULL,
	"token_details_is_active" boolean DEFAULT false NOT NULL,
	"airdrop_details_html" text DEFAULT '' NOT NULL,
	"airdrop_details_is_active" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "official_information_singleton" CHECK ("official_information"."id" = 'primary'),
	CONSTRAINT "official_information_version_positive" CHECK ("official_information"."version" > 0),
	CONSTRAINT "official_information_roadmap_complete" CHECK (("official_information"."roadmap_object_path" IS NULL AND "official_information"."roadmap_file_name" IS NULL AND "official_information"."roadmap_is_active" = false)
      OR ("official_information"."roadmap_object_path" IS NOT NULL AND "official_information"."roadmap_file_name" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "official_information_uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"object_path" text NOT NULL,
	"file_name" text NOT NULL,
	"expected_size" integer NOT NULL,
	"created_by" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "official_information_uploads_object_path_unique" UNIQUE("object_path"),
	CONSTRAINT "official_information_upload_size" CHECK ("official_information_uploads"."expected_size" > 0 AND "official_information_uploads"."expected_size" <= 20971520),
	CONSTRAINT "official_information_upload_status" CHECK ("official_information_uploads"."status" IN ('pending', 'cleanup'))
);
--> statement-breakpoint
ALTER TABLE "official_information" ADD CONSTRAINT "official_information_updated_by_app_users_clerk_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "official_information_uploads" ADD CONSTRAINT "official_information_uploads_created_by_app_users_clerk_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "official_information_upload_expiry_idx" ON "official_information_uploads" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "official_information_upload_admin_idx" ON "official_information_uploads" USING btree ("created_by","created_at");
--> statement-breakpoint
INSERT INTO "official_information" ("id") VALUES ('primary')
ON CONFLICT ("id") DO NOTHING;