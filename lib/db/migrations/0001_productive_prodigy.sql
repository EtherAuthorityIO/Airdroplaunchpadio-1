CREATE TABLE "app_users" (
	"clerk_user_id" text PRIMARY KEY NOT NULL,
	"role" text DEFAULT 'user' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_users_role_valid" CHECK ("app_users"."role" IN ('user', 'project_owner', 'admin', 'super_admin')),
	CONSTRAINT "app_users_status_valid" CHECK ("app_users"."status" IN ('active', 'suspended'))
);
