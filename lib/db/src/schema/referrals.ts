import { sql } from "drizzle-orm";
import {
  check,
  index,
  numeric,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { appUsers } from "./auth-user";
import { campaignTaskCompletions } from "./campaign-task-progress";
import { projectCampaigns } from "./project-desk";

export const referralLinks = pgTable("referral_links", {
  ownerUserId: text("owner_user_id").primaryKey().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  code: text("code").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("referral_links_code_unique").on(table.code),
]);

export const referralRelationships = pgTable("referral_relationships", {
  referredUserId: text("referred_user_id").primaryKey().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  referrerUserId: text("referrer_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "restrict" }),
  referralCode: text("referral_code").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("referral_relationship_no_self", sql`${table.referredUserId} <> ${table.referrerUserId}`),
  index("referral_relationships_referrer_idx").on(table.referrerUserId, table.createdAt),
]);

export const campaignReferralRewards = pgTable("campaign_referral_rewards", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id").notNull().references(() => projectCampaigns.id, { onDelete: "restrict" }),
  referredUserId: text("referred_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "restrict" }),
  beneficiaryUserId: text("beneficiary_user_id").references(() => appUsers.clerkUserId, { onDelete: "restrict" }),
  sourceCompletionId: uuid("source_completion_id").notNull().references(() => campaignTaskCompletions.id, { onDelete: "restrict" }),
  level: smallint("level").notNull(),
  rewardAmount: numeric("reward_amount", { precision: 78, scale: 18 }).notNull(),
  tokenSymbol: text("token_symbol").notNull(),
  status: text("status").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("campaign_referral_reward_level_valid", sql`${table.level} BETWEEN 1 AND 5`),
  check("campaign_referral_reward_amount_nonnegative", sql`${table.rewardAmount} >= 0`),
  check("campaign_referral_reward_status_valid", sql`${table.status} IN ('accrued', 'undistributed')`),
  check("campaign_referral_reward_beneficiary_status_valid", sql`
    (${table.beneficiaryUserId} IS NOT NULL AND ${table.status} = 'accrued')
    OR (${table.beneficiaryUserId} IS NULL AND ${table.status} = 'undistributed')
  `),
  uniqueIndex("campaign_referral_reward_per_user_level_unique").on(
    table.campaignId,
    table.referredUserId,
    table.level,
  ),
  index("campaign_referral_reward_beneficiary_idx").on(table.beneficiaryUserId, table.createdAt),
  index("campaign_referral_reward_campaign_idx").on(table.campaignId, table.createdAt),
]);

export const referralSponsorAssignmentSources = [
  "referral_link",
  "user_edited",
  "default_sponsor",
  "admin_correction",
] as const;

export const referralSponsorAuditLogs = pgTable("referral_sponsor_audit_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  referredUserId: text("referred_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  previousReferrerUserId: text("previous_referrer_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  newReferrerUserId: text("new_referrer_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  referralCodeUsed: text("referral_code_used"),
  assignmentSource: text("assignment_source", { enum: referralSponsorAssignmentSources }).notNull(),
  actorUserId: text("actor_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  reason: text("reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check(
    "referral_sponsor_audit_source_valid",
    sql`${table.assignmentSource} IN ('referral_link', 'user_edited', 'default_sponsor', 'admin_correction')`,
  ),
  index("referral_sponsor_audit_referred_idx").on(table.referredUserId, table.createdAt),
  index("referral_sponsor_audit_created_idx").on(table.createdAt),
]);

export type ReferralLink = typeof referralLinks.$inferSelect;
export type ReferralRelationship = typeof referralRelationships.$inferSelect;
export type CampaignReferralReward = typeof campaignReferralRewards.$inferSelect;
export type ReferralSponsorAuditLog = typeof referralSponsorAuditLogs.$inferSelect;
