ALTER TABLE "footer_settings" ALTER COLUMN "footer_text" SET DEFAULT 'Airdrop Launchpad · Campaigns are reviewed before appearing in discovery.';
UPDATE "footer_settings"
SET "footer_text" = 'Airdrop Launchpad · Campaigns are reviewed before appearing in discovery.'
WHERE "footer_text" = 'Drop Connect · Campaigns are reviewed before appearing in discovery.';