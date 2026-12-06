CREATE TABLE "official_social_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform" text NOT NULL,
	"account_name" text NOT NULL,
	"url" text NOT NULL,
	"icon_key" text,
	"icon_path" text,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "official_social_platform_valid" CHECK (length(btrim("official_social_accounts"."platform")) BETWEEN 1 AND 60),
	CONSTRAINT "official_social_name_valid" CHECK (length(btrim("official_social_accounts"."account_name")) BETWEEN 1 AND 120),
	CONSTRAINT "official_social_url_length_valid" CHECK (length("official_social_accounts"."url") BETWEEN 1 AND 2048),
	CONSTRAINT "official_social_icon_choice_valid" CHECK (("official_social_accounts"."icon_key" IS NOT NULL AND "official_social_accounts"."icon_path" IS NULL) OR ("official_social_accounts"."icon_key" IS NULL AND "official_social_accounts"."icon_path" IS NOT NULL)),
	CONSTRAINT "official_social_order_valid" CHECK ("official_social_accounts"."sort_order" >= 0),
	CONSTRAINT "official_social_version_valid" CHECK ("official_social_accounts"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "public_faqs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seed_key" text,
	"question" text NOT NULL,
	"answer" text NOT NULL,
	"category" text DEFAULT 'General' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "public_faq_question_valid" CHECK (length(btrim("public_faqs"."question")) BETWEEN 1 AND 300),
	CONSTRAINT "public_faq_answer_valid" CHECK (length(btrim("public_faqs"."answer")) BETWEEN 1 AND 6000),
	CONSTRAINT "public_faq_category_valid" CHECK (length(btrim("public_faqs"."category")) BETWEEN 1 AND 80),
	CONSTRAINT "public_faq_order_valid" CHECK ("public_faqs"."sort_order" >= 0),
	CONSTRAINT "public_faq_version_valid" CHECK ("public_faqs"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "official_social_accounts" ADD CONSTRAINT "official_social_accounts_updated_by_app_users_clerk_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_faqs" ADD CONSTRAINT "public_faqs_updated_by_app_users_clerk_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "official_social_accounts_order_idx" ON "official_social_accounts" USING btree ("active","sort_order","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "public_faq_seed_key_unique" ON "public_faqs" USING btree ("seed_key");--> statement-breakpoint
CREATE INDEX "public_faq_public_order_idx" ON "public_faqs" USING btree ("active","sort_order","created_at");--> statement-breakpoint
INSERT INTO "official_social_accounts" ("platform", "account_name", "url", "icon_key", "active", "sort_order")
SELECT
  item->>'platform',
  CASE item->>'platform'
    WHEN 'x' THEN 'X'
    ELSE upper(left(item->>'platform', 1)) || substr(item->>'platform', 2)
  END,
  item->>'url',
  item->>'platform',
  true,
  (entry.ordinality - 1)::integer
FROM "footer_settings" AS settings
CROSS JOIN LATERAL jsonb_array_elements(settings."social_links") WITH ORDINALITY AS entry(item, ordinality)
WHERE item->>'platform' IN ('telegram', 'x', 'discord', 'instagram', 'facebook', 'youtube', 'medium', 'linkedin')
  AND length(item->>'url') BETWEEN 1 AND 2048
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "public_faqs" ("seed_key", "question", "answer", "category", "active", "sort_order")
VALUES
('launchpad-01', 'What is Airdrop Launchpad?', 'Airdrop Launchpad is a platform designed to help users discover and explore upcoming, running, inactive, and completed airdrop campaigns from different blockchain projects.', 'General', true, 0),
('launchpad-02', 'How can I join Airdrop Launchpad?', 'Users can create an account on Airdrop Launchpad and access the available platform features through their user dashboard.', 'Getting Started', true, 1),
('launchpad-03', 'What types of airdrops are available?', 'The platform organizes airdrops into Upcoming Airdrop, Running Airdrop, Inactive Airdrop, and Completed Airdrop categories.', 'Campaigns', true, 2),
('launchpad-04', 'What is the difference between Testnet and Mainnet Airdrops?', 'Testnet airdrops involve participation in blockchain test networks, while Mainnet airdrops involve projects operating on their main blockchain networks.', 'Campaigns', true, 3),
('launchpad-05', 'How can I find new airdrop opportunities?', 'Users can explore the project discovery section, browse the airdrop calendar, and use available filters to find relevant opportunities.', 'Campaigns', true, 4),
('launchpad-06', 'How can I participate in an airdrop?', 'Open the relevant project details page, review its requirements and available tasks, and follow the participation instructions provided by the project.', 'Campaigns', true, 5),
('launchpad-07', 'How can I check whether an airdrop is active?', 'Check the project''s status, starting date, ending date, and claim status displayed on its details page.', 'Campaigns', true, 6),
('launchpad-08', 'What does Claim Live mean?', 'Claim Live indicates that the project''s claim process is currently marked as available. Users should check the project''s official instructions before claiming.', 'Rewards', true, 7),
('launchpad-09', 'Does Airdrop Launchpad guarantee airdrop rewards?', 'No. Airdrop rewards are determined by the respective blockchain projects. Airdrop Launchpad does not guarantee that every participant will receive rewards.', 'Rewards', true, 8),
('launchpad-10', 'How can I identify official Airdrop Launchpad social media accounts?', 'Visit the Official Social Media section in the website footer. Only trust the accounts linked through this official section.', 'Safety', true, 9),
('launchpad-11', 'How can I receive the latest platform updates?', 'Users can follow the official social media accounts and enable browser notifications to receive supported platform updates.', 'Updates', true, 10),
('launchpad-12', 'How can I contact Airdrop Launchpad?', 'Users should use the official contact information and communication links published on the Airdrop Launchpad website.', 'Support', true, 11)
ON CONFLICT ("seed_key") DO NOTHING;