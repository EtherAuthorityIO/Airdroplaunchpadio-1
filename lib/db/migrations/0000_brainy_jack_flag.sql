CREATE TABLE "foundation_installation" (
	"id" text PRIMARY KEY NOT NULL,
	"schema_version" integer NOT NULL,
	"environment" text NOT NULL,
	"installed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "foundation_singleton" CHECK ("foundation_installation"."id" = 'primary'),
	CONSTRAINT "foundation_schema_positive" CHECK ("foundation_installation"."schema_version" > 0),
	CONSTRAINT "foundation_environment" CHECK ("foundation_installation"."environment" IN ('development', 'staging', 'production'))
);
