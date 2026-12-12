import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsers } from "./auth-user";

export const telegramExistingUserPolicies = ["grandfathered", "require_onboarding"] as const;
export const telegramVerificationStatuses = ["unverified", "pending", "verified", "failed", "revoked"] as const;
export const telegramHandleChangeSources = ["telegram_verification", "user_profile_update", "admin_correction"] as const;

export const telegramOnboardingSettings = pgTable("telegram_onboarding_settings", {
  id: text("id").primaryKey().default("primary"),
  onboardingEnabled: boolean("onboarding_enabled").notNull().default(true),
  telegramVerificationRequired: boolean("telegram_verification_required").notNull().default(true),
  accountConfirmationRequired: boolean("account_confirmation_required").notNull().default(true),
  existingUserPolicy: text("existing_user_policy", { enum: telegramExistingUserPolicies })
    .notNull()
    .default("grandfathered"),
  existingUserCutoffAt: timestamp("existing_user_cutoff_at", { withTimezone: true }).notNull().defaultNow(),
  officialGroupTitle: text("official_group_title").notNull().default("Airdrop Launchpad Official Telegram Group"),
  officialGroupUrl: text("official_group_url").notNull().default(""),
  officialGroupChatId: text("official_group_chat_id"),
  botUsername: text("bot_username").notNull().default(""),
  companyTelegramHandle: text("company_telegram_handle").notNull().default(""),
  qrCodeEnabled: boolean("qr_code_enabled").notNull().default(true),
  defaultSponsorUserId: text("default_sponsor_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  welcomeHeadline: text("welcome_headline").notNull().default("Welcome to Airdrop Launchpad!"),
  welcomeMessage: text("welcome_message")
    .notNull()
    .default("Join our official Telegram community, verify your Telegram account, and confirm your account details to activate your personal referral link and unlock your User Dashboard."),
  instructions: text("instructions")
    .notNull()
    .default("1. Join the official Airdrop Launchpad Telegram group using the button or QR code.\n2. Click Verify Telegram Account and start our verification bot in Telegram.\n3. Confirm your account details to activate your personal referral link."),
  updatedBy: text("updated_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("telegram_onboarding_settings_singleton", sql`${table.id} = 'primary'`),
  check("telegram_onboarding_settings_policy_valid", sql`${table.existingUserPolicy} IN ('grandfathered', 'require_onboarding')`),
]);

export const userTelegramOnboarding = pgTable("user_telegram_onboarding", {
  clerkUserId: text("clerk_user_id").primaryKey().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  telegramUserId: text("telegram_user_id"),
  telegramUsername: text("telegram_username"),
  normalizedTelegramUsername: text("normalized_telegram_username"),
  telegramFirstName: text("telegram_first_name"),
  telegramLastName: text("telegram_last_name"),
  telegramVerificationStatus: text("telegram_verification_status", { enum: telegramVerificationStatuses })
    .notNull()
    .default("unverified"),
  telegramVerifiedAt: timestamp("telegram_verified_at", { withTimezone: true }),
  telegramMembershipCheckedAt: timestamp("telegram_membership_checked_at", { withTimezone: true }),
  telegramMembershipStatus: text("telegram_membership_status"),
  accountConfirmedAt: timestamp("account_confirmed_at", { withTimezone: true }),
  referralLinkActivatedAt: timestamp("referral_link_activated_at", { withTimezone: true }),
  onboardingCompletedAt: timestamp("onboarding_completed_at", { withTimezone: true }),
  grandfatheredAt: timestamp("grandfathered_at", { withTimezone: true }),
  lastFailureReason: text("last_failure_reason"),
  verificationAttemptsInWindow: integer("verification_attempts_in_window").notNull().default(0),
  verificationWindowStartedAt: timestamp("verification_window_started_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check(
    "user_telegram_onboarding_status_valid",
    sql`${table.telegramVerificationStatus} IN ('unverified', 'pending', 'verified', 'failed', 'revoked')`,
  ),
  uniqueIndex("user_telegram_onboarding_telegram_user_id_unique")
    .on(table.telegramUserId)
    .where(sql`${table.telegramUserId} IS NOT NULL`),
  index("user_telegram_onboarding_norm_username_idx")
    .on(table.normalizedTelegramUsername)
    .where(sql`${table.normalizedTelegramUsername} IS NOT NULL`),
  index("user_telegram_onboarding_status_idx").on(table.telegramVerificationStatus, table.updatedAt),
  index("user_telegram_onboarding_completed_idx").on(table.onboardingCompletedAt),
]);

export const userTelegramHandleHistory = pgTable("user_telegram_handle_history", {
  id: uuid("id").primaryKey().defaultRandom(),
  clerkUserId: text("clerk_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  telegramUserId: text("telegram_user_id"),
  telegramUsername: text("telegram_username").notNull(),
  normalizedUsername: text("normalized_username").notNull(),
  changeSource: text("change_source", { enum: telegramHandleChangeSources })
    .notNull()
    .default("telegram_verification"),
  changedByUserId: text("changed_by_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  reason: text("reason"),
  activeFrom: timestamp("active_from", { withTimezone: true }).notNull().defaultNow(),
  activeUntil: timestamp("active_until", { withTimezone: true }),
}, (table) => [
  check(
    "user_telegram_handle_history_source_valid",
    sql`${table.changeSource} IN ('telegram_verification', 'user_profile_update', 'admin_correction')`,
  ),
  index("user_telegram_handle_history_user_idx").on(table.clerkUserId, table.activeFrom),
  index("user_telegram_handle_history_norm_idx").on(table.normalizedUsername, table.activeFrom),
]);

export const telegramVerificationTokens = pgTable("telegram_verification_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  clerkUserId: text("clerk_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  telegramUserId: text("telegram_user_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("telegram_verification_tokens_hash_unique").on(table.tokenHash),
  index("telegram_verification_tokens_user_idx").on(table.clerkUserId, table.createdAt),
]);

export const telegramOnboardingAuditLogs = pgTable("telegram_onboarding_audit_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  targetUserId: text("target_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  actorUserId: text("actor_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  action: text("action").notNull(),
  telegramUserId: text("telegram_user_id"),
  details: text("details"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("telegram_onboarding_audit_logs_target_idx").on(table.targetUserId, table.createdAt),
  index("telegram_onboarding_audit_logs_created_idx").on(table.createdAt),
]);

export const insertTelegramOnboardingSettingsSchema = createInsertSchema(telegramOnboardingSettings)
  .omit({ createdAt: true, updatedAt: true });
export const insertUserTelegramOnboardingSchema = createInsertSchema(userTelegramOnboarding)
  .omit({ createdAt: true, updatedAt: true });

export type TelegramOnboardingSettings = typeof telegramOnboardingSettings.$inferSelect;
export type UserTelegramOnboarding = typeof userTelegramOnboarding.$inferSelect;
export type UserTelegramHandleHistory = typeof userTelegramHandleHistory.$inferSelect;
export type TelegramVerificationToken = typeof telegramVerificationTokens.$inferSelect;
export type TelegramOnboardingAuditLog = typeof telegramOnboardingAuditLogs.$inferSelect;
