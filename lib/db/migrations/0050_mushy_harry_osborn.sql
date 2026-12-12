CREATE TABLE "app_auth_identities" (
	"clerk_user_id" text PRIMARY KEY NOT NULL,
	"app_user_id" text NOT NULL,
	"linked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_auth_identities" ADD CONSTRAINT "app_auth_identities_app_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("app_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_auth_identities_app_user_idx" ON "app_auth_identities" USING btree ("app_user_id");