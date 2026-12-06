ALTER TABLE "community_activities" DROP CONSTRAINT "community_activity_type_valid";--> statement-breakpoint
ALTER TABLE "community_activity_settings" ALTER COLUMN "enabled_event_types" SET DEFAULT '["user_joined","task_completed","referral_reward_accrued","claim_verified","deposit_verified","withdrawal_verified","project_viewed","blog_viewed"]'::jsonb;--> statement-breakpoint
ALTER TABLE "community_activities" ADD CONSTRAINT "community_activity_type_valid" CHECK ("community_activities"."event_type" IN ('user_joined', 'task_completed', 'referral_reward_accrued', 'claim_verified', 'deposit_verified', 'withdrawal_verified', 'project_viewed', 'blog_viewed'));--> statement-breakpoint
-- Extend the former all-events default, but preserve custom Admin selections.
UPDATE "community_activity_settings"
SET "enabled_event_types" = "enabled_event_types" || '["project_viewed","blog_viewed"]'::jsonb
WHERE "enabled_event_types" @> '["user_joined","task_completed","referral_reward_accrued","claim_verified","deposit_verified","withdrawal_verified"]'::jsonb
AND NOT ("enabled_event_types" ? 'project_viewed')
AND NOT ("enabled_event_types" ? 'blog_viewed');