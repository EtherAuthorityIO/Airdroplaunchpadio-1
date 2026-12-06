CREATE TABLE "safety_guide_faqs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"revision_id" uuid NOT NULL,
	"faq_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "safety_guide_faq_order_valid" CHECK ("safety_guide_faqs"."sort_order" >= 0)
);
--> statement-breakpoint
CREATE TABLE "safety_guide_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seed_key" text,
	"title" text NOT NULL,
	"meta_description" text NOT NULL,
	"status" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" text,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "safety_guide_revision_title_valid" CHECK (length(btrim("safety_guide_revisions"."title")) BETWEEN 1 AND 180),
	CONSTRAINT "safety_guide_revision_description_valid" CHECK (length(btrim("safety_guide_revisions"."meta_description")) BETWEEN 1 AND 320),
	CONSTRAINT "safety_guide_revision_status_valid" CHECK ("safety_guide_revisions"."status" IN ('draft', 'published', 'archived')),
	CONSTRAINT "safety_guide_revision_version_valid" CHECK ("safety_guide_revisions"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "safety_guide_sections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"revision_id" uuid NOT NULL,
	"seed_key" text,
	"heading" text NOT NULL,
	"body" text NOT NULL,
	"icon_key" text,
	"icon_path" text,
	"image_path" text,
	"image_alt" text,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "safety_guide_section_heading_valid" CHECK (length(btrim("safety_guide_sections"."heading")) BETWEEN 1 AND 180),
	CONSTRAINT "safety_guide_section_body_valid" CHECK (length(btrim("safety_guide_sections"."body")) BETWEEN 1 AND 24000),
	CONSTRAINT "safety_guide_section_order_valid" CHECK ("safety_guide_sections"."sort_order" >= 0),
	CONSTRAINT "safety_guide_section_version_valid" CHECK ("safety_guide_sections"."version" >= 1),
	CONSTRAINT "safety_guide_section_icon_choice_valid" CHECK ("safety_guide_sections"."icon_key" IS NULL OR "safety_guide_sections"."icon_path" IS NULL)
);
--> statement-breakpoint
CREATE TABLE "safety_guide_state" (
	"id" text PRIMARY KEY DEFAULT 'primary' NOT NULL,
	"draft_revision_id" uuid,
	"published_revision_id" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "safety_guide_state_singleton" CHECK ("safety_guide_state"."id" = 'primary'),
	CONSTRAINT "safety_guide_state_version_valid" CHECK ("safety_guide_state"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "safety_guide_warnings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"revision_id" uuid NOT NULL,
	"seed_key" text,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"severity" text DEFAULT 'warning' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "safety_guide_warning_title_valid" CHECK (length(btrim("safety_guide_warnings"."title")) BETWEEN 1 AND 180),
	CONSTRAINT "safety_guide_warning_body_valid" CHECK (length(btrim("safety_guide_warnings"."body")) BETWEEN 1 AND 3000),
	CONSTRAINT "safety_guide_warning_severity_valid" CHECK ("safety_guide_warnings"."severity" IN ('critical', 'warning', 'info')),
	CONSTRAINT "safety_guide_warning_order_valid" CHECK ("safety_guide_warnings"."sort_order" >= 0),
	CONSTRAINT "safety_guide_warning_version_valid" CHECK ("safety_guide_warnings"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "safety_report_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"actor_user_id" text,
	"action" text NOT NULL,
	"from_status" text,
	"to_status" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "safety_report_event_action_valid" CHECK ("safety_report_events"."action" IN ('submitted', 'status_changed', 'internal_note_added', 'deleted'))
);
--> statement-breakpoint
CREATE TABLE "safety_report_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"author_user_id" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "safety_report_note_body_valid" CHECK (length(btrim("safety_report_notes"."body")) BETWEEN 1 AND 4000)
);
--> statement-breakpoint
CREATE TABLE "safety_report_uploads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reporter_user_id" text NOT NULL,
	"object_path" text NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"report_id" uuid,
	"final_object_path" text,
	"final_content_type" text,
	"final_size" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attached_at" timestamp with time zone,
	CONSTRAINT "safety_report_upload_content_type_valid" CHECK ("safety_report_uploads"."content_type" IN ('image/png', 'image/jpeg', 'image/webp')),
	CONSTRAINT "safety_report_upload_size_valid" CHECK ("safety_report_uploads"."size" BETWEEN 1 AND 5242880),
	CONSTRAINT "safety_report_upload_final_size_valid" CHECK ("safety_report_uploads"."final_size" IS NULL OR "safety_report_uploads"."final_size" BETWEEN 1 AND 5242880)
);
--> statement-breakpoint
CREATE TABLE "safety_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"reporter_user_id" text NOT NULL,
	"category" text NOT NULL,
	"name" text NOT NULL,
	"suspicious_url" text,
	"description" text NOT NULL,
	"status" text DEFAULT 'submitted' NOT NULL,
	"submission_key" uuid NOT NULL,
	"fingerprint" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "safety_report_reference_valid" CHECK (length(btrim("safety_reports"."reference")) BETWEEN 8 AND 40),
	CONSTRAINT "safety_report_category_valid" CHECK ("safety_reports"."category" IN ('fake_launchpad_account', 'suspicious_project_listing', 'fake_claim_link', 'fraudulent_social_account', 'phishing_website', 'suspicious_platform_content', 'other')),
	CONSTRAINT "safety_report_name_valid" CHECK (length(btrim("safety_reports"."name")) BETWEEN 1 AND 160),
	CONSTRAINT "safety_report_url_length_valid" CHECK ("safety_reports"."suspicious_url" IS NULL OR length("safety_reports"."suspicious_url") <= 2048),
	CONSTRAINT "safety_report_description_valid" CHECK (length(btrim("safety_reports"."description")) BETWEEN 1 AND 8000),
	CONSTRAINT "safety_report_status_valid" CHECK ("safety_reports"."status" IN ('submitted', 'under_review', 'resolved', 'rejected')),
	CONSTRAINT "safety_report_version_valid" CHECK ("safety_reports"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "safety_guide_faqs" ADD CONSTRAINT "safety_guide_faqs_revision_id_safety_guide_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."safety_guide_revisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_guide_faqs" ADD CONSTRAINT "safety_guide_faqs_faq_id_public_faqs_id_fk" FOREIGN KEY ("faq_id") REFERENCES "public"."public_faqs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_guide_revisions" ADD CONSTRAINT "safety_guide_revisions_created_by_app_users_clerk_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_guide_sections" ADD CONSTRAINT "safety_guide_sections_revision_id_safety_guide_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."safety_guide_revisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_guide_state" ADD CONSTRAINT "safety_guide_state_draft_revision_id_safety_guide_revisions_id_fk" FOREIGN KEY ("draft_revision_id") REFERENCES "public"."safety_guide_revisions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_guide_state" ADD CONSTRAINT "safety_guide_state_published_revision_id_safety_guide_revisions_id_fk" FOREIGN KEY ("published_revision_id") REFERENCES "public"."safety_guide_revisions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_guide_state" ADD CONSTRAINT "safety_guide_state_updated_by_app_users_clerk_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_guide_warnings" ADD CONSTRAINT "safety_guide_warnings_revision_id_safety_guide_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."safety_guide_revisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_report_events" ADD CONSTRAINT "safety_report_events_actor_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_report_notes" ADD CONSTRAINT "safety_report_notes_report_id_safety_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."safety_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_report_notes" ADD CONSTRAINT "safety_report_notes_author_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_report_uploads" ADD CONSTRAINT "safety_report_uploads_reporter_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("reporter_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_report_uploads" ADD CONSTRAINT "safety_report_uploads_report_id_safety_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."safety_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "safety_reports" ADD CONSTRAINT "safety_reports_reporter_user_id_app_users_clerk_user_id_fk" FOREIGN KEY ("reporter_user_id") REFERENCES "public"."app_users"("clerk_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "safety_guide_faq_revision_faq_unique" ON "safety_guide_faqs" USING btree ("revision_id","faq_id");--> statement-breakpoint
CREATE INDEX "safety_guide_faq_order_idx" ON "safety_guide_faqs" USING btree ("revision_id","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "safety_guide_revision_seed_key_unique" ON "safety_guide_revisions" USING btree ("seed_key");--> statement-breakpoint
CREATE INDEX "safety_guide_revision_status_idx" ON "safety_guide_revisions" USING btree ("status","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "safety_guide_section_seed_unique" ON "safety_guide_sections" USING btree ("revision_id","seed_key");--> statement-breakpoint
CREATE INDEX "safety_guide_sections_order_idx" ON "safety_guide_sections" USING btree ("revision_id","active","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "safety_guide_warning_seed_unique" ON "safety_guide_warnings" USING btree ("revision_id","seed_key");--> statement-breakpoint
CREATE INDEX "safety_guide_warnings_order_idx" ON "safety_guide_warnings" USING btree ("revision_id","active","sort_order");--> statement-breakpoint
CREATE INDEX "safety_report_events_report_created_idx" ON "safety_report_events" USING btree ("report_id","created_at");--> statement-breakpoint
CREATE INDEX "safety_report_notes_report_created_idx" ON "safety_report_notes" USING btree ("report_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "safety_report_upload_object_unique" ON "safety_report_uploads" USING btree ("object_path");--> statement-breakpoint
CREATE UNIQUE INDEX "safety_report_upload_report_unique" ON "safety_report_uploads" USING btree ("report_id");--> statement-breakpoint
CREATE INDEX "safety_report_upload_owner_idx" ON "safety_report_uploads" USING btree ("reporter_user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "safety_report_reference_unique" ON "safety_reports" USING btree ("reference");--> statement-breakpoint
CREATE UNIQUE INDEX "safety_report_user_submission_unique" ON "safety_reports" USING btree ("reporter_user_id","submission_key");--> statement-breakpoint
CREATE INDEX "safety_report_queue_idx" ON "safety_reports" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "safety_report_user_fingerprint_idx" ON "safety_reports" USING btree ("reporter_user_id","fingerprint","created_at");
--> statement-breakpoint
INSERT INTO "safety_guide_revisions" ("seed_key", "title", "meta_description", "status", "published_at")
VALUES
  ('safety-guide-published-v1', 'Stay Safe – Airdrop Launchpad Security Guide', 'Practical guidance for checking airdrop projects, protecting wallets, reviewing transactions, and reporting suspicious activity on Airdrop Launchpad.', 'published', now()),
  ('safety-guide-draft-v1', 'Stay Safe – Airdrop Launchpad Security Guide', 'Practical guidance for checking airdrop projects, protecting wallets, reviewing transactions, and reporting suspicious activity on Airdrop Launchpad.', 'draft', NULL)
ON CONFLICT ("seed_key") DO NOTHING;--> statement-breakpoint
INSERT INTO "safety_guide_state" ("id", "draft_revision_id", "published_revision_id")
SELECT 'primary',
       (SELECT "id" FROM "safety_guide_revisions" WHERE "seed_key" = 'safety-guide-draft-v1'),
       (SELECT "id" FROM "safety_guide_revisions" WHERE "seed_key" = 'safety-guide-published-v1')
ON CONFLICT ("id") DO NOTHING;--> statement-breakpoint
INSERT INTO "safety_guide_sections" ("revision_id", "seed_key", "heading", "body", "icon_key", "active", "sort_order")
SELECT revision."id", section."seed_key", section."heading", replace(section."body", E'\\\\n', chr(10)), section."icon_key", true, section."sort_order"
FROM "safety_guide_revisions" AS revision
CROSS JOIN (VALUES
  ('introduction', 'Protect yourself in the airdrop ecosystem', 'Airdrop campaigns combine project announcements, external websites, social channels, wallets and blockchain transactions. Scammers can imitate each of those steps: fake airdrop websites, lookalike social accounts, forged reward messages, malicious links and unsafe wallet permissions are common risks.\\n\\nTreat campaign information as a starting point for your own checks. Independently verify the project, domain, network and instructions through sources you trust before connecting a wallet or signing anything. You are responsible for checking external projects and links before acting. A listing or link on Airdrop Launchpad is not a guarantee that an external project is legitimate, safe, solvent or rewarding.', 'shield-check', 0),
  ('project-warning-signs', 'How to identify suspicious airdrop projects', 'Pause and research independently when a campaign promises guaranteed or unrealistic rewards, asks for an advance payment to release free tokens, impersonates a known project, or links to an unofficial claim page. Other warning signs include pressure to connect immediately, unclear project details, misspelled or lookalike domains, fake social announcements, requests for recovery phrases, and instructions to install an unknown app or browser extension.\\n\\nCheck the project domain character by character. Compare announcements with the project’s independently verified channels, search for the same campaign details from more than one reliable source, and do not rely on a screenshot or a direct message as proof. If the details cannot be verified, do not connect or sign.', 'search-check', 1),
  ('wallet-security', 'Protect your wallet and recovery information', 'Never share a private key, seed phrase, recovery phrase, wallet password or one-time authentication code. A legitimate airdrop does not need those secrets. Never type a recovery phrase into a campaign page, support chat or unsolicited verification form.\\n\\nConsider using a separate wallet for experimental participation, keep valuable assets in a well-secured wallet, and verify the exact website domain before connecting. Review every connection request. Disconnect sites you no longer use, and periodically inspect token approvals with trusted wallet tools. Revoke permissions you do not recognize or no longer need; revoking an approval may itself require a network transaction and fee.', 'key-round', 2),
  ('connection-signing-approvals', 'Understand wallet connections, signatures and transactions', 'A wallet connection shares limited public information, such as an address, with a site; it is not the same as approving a transaction. A message signature proves control of an address for a specific message, but its meaning depends on what the wallet displays and what the site requests. A token approval can let a contract spend tokens up to an indicated amount. A confirmed blockchain transaction changes on-chain state and may be irreversible. These actions are different and none is automatically safe.\\n\\nBefore signing or approving, verify the domain and selected network, read the wallet confirmation screen, review the contract and requested permissions, and check the approval amount. Reject requests that do not match the action you intended. If the wallet prompt is unclear, cancel and verify the instructions using an official project source.', 'fingerprint', 3),
  ('claim-scams', 'Avoid fake claim links and reward scams', 'Scammers create imitation claim pages, eligibility checkers, token-distribution notices and wallet-verification forms. They may contact users through Telegram, Discord, X or another social network and claim a reward will expire unless the user acts immediately. An unsolicited direct message is not proof that a campaign or claim is real.\\n\\nOpen claim instructions from independently verified project sources. Check the project website and official announcements; compare the domain carefully. Never pay an unknown person to unlock a reward, never disclose wallet credentials to claim tokens, and never sign a request just because a message says it is required for verification.', 'link-2-off', 4),
  ('testnet-mainnet', 'Participate carefully on Testnet and Mainnet', 'Testnet activity takes place on a development network. Testnet tokens generally have no guaranteed monetary value, and a test campaign does not promise future Mainnet tokens or rewards. Use a separate test wallet where appropriate and never expose valuable wallet credentials.\\n\\nMainnet activity can involve real assets and network fees. Check the selected network, destination, amount, contract details and requested approvals before confirming. Verify contract addresses against the project’s official sources. A Mainnet listing still does not guarantee that a project will distribute tokens or that you will qualify. Network fees are paid to the blockchain network for processing; do not send funds to an unknown person as an alleged fee to unlock a reward.', 'layers-3', 5),
  ('personal-information', 'Protect your account and personal information', 'Do not share passwords or one-time codes, including with anyone claiming to be support. Be cautious when an unknown project representative requests identity details, documents or contact information. Never upload identity documents to an unverified site.\\n\\nUse strong, unique passwords and enable security features offered by your identity and wallet providers. Treat unexpected emails, attachments, QR codes and chat links with care. Airdrop Launchpad staff will not ask for your wallet recovery phrase or password.', 'user-round-shield', 6),
  ('social-safety', 'Stay safe on Telegram, Discord and social media', 'Fake support accounts, administrators, moderators, giveaway announcements, verification bots and unofficial group invitations often copy a project name or logo. A familiar logo or display name does not prove that an account is genuine. Be especially cautious of direct messages asking for payment, a wallet connection, a signature, a password or recovery phrase.\\n\\nVerify Airdrop Launchpad communication channels through the official accounts published on this website. For a project’s channels, navigate from its independently verified website rather than following an unsolicited invitation. Do not assume that a moderator or account is authentic because it appears in a group.', 'messages-square', 7),
  ('using-launchpad', 'Use Airdrop Launchpad carefully', 'Read the project and campaign information before participating. Check whether the listing is Upcoming, Running, Inactive or Completed, review its displayed start and end dates, examine the available tasks and requirements, and check the claim status before attempting a claim. Verify external project links through the project’s own official sources. Avoid links shared by unknown users.\\n\\nCampaign details and availability can change. Airdrop Launchpad is an airdrop discovery and information platform; it does not guarantee that an external project is legitimate, secure or will distribute rewards. Campaign information is not financial, investment or wallet-security advice. Do not treat a listing, a “Claim Live” label or a community message as a promise of eligibility or payment.', 'clipboard-check', 8),
  ('suspected-scam', 'What to do if you suspect a scam', '1. Stop interacting with the suspicious website or account.\\n2. Do not sign additional messages or transactions.\\n3. Never share a private key, recovery phrase or password.\\n4. If you approved a suspicious token allowance, review it with a trusted wallet or blockchain tool and revoke permissions you do not need. Revocation can require a network fee.\\n5. If wallet credentials may be compromised, contact the wallet provider through its verified support channel and consider moving remaining assets to a secure wallet you control. Never give a helper your recovery phrase.\\n6. Save relevant URLs, transaction IDs and screenshots without reopening unsafe links.\\n7. Submit a report through the official Airdrop Launchpad reporting form so Admin can review it.\\n\\nDo not send additional funds to anyone promising recovery. No platform or support person can promise that stolen funds will be recovered.', 'life-buoy', 9)
) AS section("seed_key", "heading", "body", "icon_key", "sort_order")
WHERE revision."seed_key" IN ('safety-guide-published-v1', 'safety-guide-draft-v1')
ON CONFLICT ("revision_id", "seed_key") DO NOTHING;--> statement-breakpoint
INSERT INTO "safety_guide_warnings" ("revision_id", "seed_key", "title", "body", "severity", "active", "sort_order")
SELECT revision."id", warning."seed_key", warning."title", warning."body", warning."severity", true, warning."sort_order"
FROM "safety_guide_revisions" AS revision
CROSS JOIN (VALUES
  ('never-share-secrets', 'Never share your seed phrase or private key', 'No legitimate airdrop or support agent needs your recovery phrase, private key, wallet password or OTP.', 'critical', 0),
  ('no-unlock-payments', 'Do not pay strangers to unlock free rewards', 'Never send funds to an unknown person who promises to release tokens, verify your wallet or recover assets.', 'critical', 1),
  ('verify-links', 'Verify official links before you connect', 'Navigate from a verified project source and check the full domain. Logos, screenshots and unsolicited messages can be copied.', 'warning', 2),
  ('read-wallet-prompts', 'Read every wallet prompt before signing', 'Check the network, contract, amount and requested permissions. Cancel requests you did not expect or cannot understand.', 'warning', 3),
  ('no-reward-guarantee', 'Rewards are not guaranteed', 'A campaign listing or testnet activity is not a promise of eligibility, future tokens or payment.', 'info', 4),
  ('network-fees', 'Network fees are not payments to a stranger', 'A real blockchain transaction can require a network fee, but do not transfer funds to an unknown account to unlock a reward.', 'warning', 5)
) AS warning("seed_key", "title", "body", "severity", "sort_order")
WHERE revision."seed_key" IN ('safety-guide-published-v1', 'safety-guide-draft-v1')
ON CONFLICT ("revision_id", "seed_key") DO NOTHING;--> statement-breakpoint
WITH safety_faq_seeds("seed_key", "question", "answer", "sort_order") AS (VALUES
  ('safety-guide-faq-01', 'How do I identify a fake airdrop?', 'Watch for guaranteed or unrealistic rewards, advance-payment requests, lookalike domains, unofficial claim links, pressure to act immediately, requests for recovery phrases, and unknown apps. Verify the project through independently reached official sources before connecting or signing.', 0),
  ('safety-guide-faq-03', 'Is it safe to connect my wallet?', 'A connection is not the same as a transaction, but it reveals your public address and can lead to risky prompts. Check the exact domain and network, and review every signature, approval and transaction separately. Cancel anything unexpected.', 2),
  ('safety-guide-faq-04', 'Should I share my seed phrase to claim an airdrop?', 'No. Never disclose a seed phrase, recovery phrase or private key to claim tokens. A legitimate campaign does not need your wallet secrets.', 3),
  ('safety-guide-faq-06', 'What should I do if someone impersonates Airdrop Launchpad?', 'Do not reply, share information or follow their links. Verify channels through the official accounts published on this website, preserve screenshots or URLs, and submit a suspicious-activity report for Admin review.', 5),
  ('safety-guide-faq-07', 'What should I do if I click a suspicious claim link?', 'Stop interacting with the page and do not sign additional requests. If you approved a token allowance, review it with a trusted wallet tool. If credentials may be compromised, contact the wallet provider through verified support and consider securing remaining assets.', 6),
  ('safety-guide-faq-08', 'How can I protect my wallet from malicious approvals?', 'Check the domain, network, contract and allowance amount before approval. Reject requests you did not expect. Periodically review token permissions using trusted tools and revoke approvals you no longer need; revocation may require a network fee.', 7),
  ('safety-guide-faq-09', 'Are Testnet airdrops guaranteed to provide rewards?', 'No. Testnet tokens generally have no guaranteed monetary value, and Testnet participation does not promise a later Mainnet reward. Review the project’s own published terms.', 8),
  ('safety-guide-faq-10', 'How can I report a suspicious project?', 'Use the “Report a Suspicious Project or Activity” form on this page. Sign in to submit a category, details and optional screenshot. Admin reviews reports privately; a report alone does not determine a project’s status.', 9),
  ('safety-guide-faq-11', 'Does Airdrop Launchpad directly control external project websites?', 'No. Airdrop Launchpad is a discovery and information platform and does not control external websites or guarantee their safety, project legitimacy or reward distribution. Verify external links independently.', 10),
  ('safety-guide-faq-12', 'What should I check before participating in a Mainnet airdrop?', 'Verify the official project website and contract information, confirm the selected network, review the transaction destination and amount, understand any token approvals, and account for real network fees. Do not assume a reward is guaranteed.', 11)
)
INSERT INTO "public_faqs" ("seed_key", "question", "answer", "category", "active", "sort_order")
SELECT seed."seed_key", seed."question", seed."answer", 'Safety', true, 100 + seed."sort_order"
FROM safety_faq_seeds AS seed
WHERE NOT EXISTS (
  SELECT 1 FROM "public_faqs" AS existing
  WHERE lower(btrim(existing."question")) = lower(btrim(seed."question"))
)
ON CONFLICT ("seed_key") DO NOTHING;--> statement-breakpoint
WITH safety_faqs("sort_order", "question") AS (VALUES
  (0, 'How do I identify a fake airdrop?'),
  (1, 'Does Airdrop Launchpad guarantee airdrop rewards?'),
  (2, 'Is it safe to connect my wallet?'),
  (3, 'Should I share my seed phrase to claim an airdrop?'),
  (4, 'How can I identify official Airdrop Launchpad social media accounts?'),
  (5, 'What should I do if someone impersonates Airdrop Launchpad?'),
  (6, 'What should I do if I click a suspicious claim link?'),
  (7, 'How can I protect my wallet from malicious approvals?'),
  (8, 'Are Testnet airdrops guaranteed to provide rewards?'),
  (9, 'How can I report a suspicious project?'),
  (10, 'Does Airdrop Launchpad directly control external project websites?'),
  (11, 'What should I check before participating in a Mainnet airdrop?')
)
INSERT INTO "safety_guide_faqs" ("revision_id", "faq_id", "sort_order")
SELECT revision."id", faq."id", question."sort_order"
FROM "safety_guide_revisions" AS revision
CROSS JOIN safety_faqs AS question
JOIN "public_faqs" AS faq ON lower(btrim(faq."question")) = lower(btrim(question."question"))
WHERE revision."seed_key" IN ('safety-guide-published-v1', 'safety-guide-draft-v1')
ON CONFLICT ("revision_id", "faq_id") DO NOTHING;