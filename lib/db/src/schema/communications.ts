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
import { dashboardAnnouncements } from "./dashboard-announcements";
import { newsletterSubscribers } from "./newsletter";

export const emailSettings = pgTable("email_settings", {
  id: text("id").primaryKey().default("primary"),
  senderName: text("sender_name"),
  senderEmail: text("sender_email"),
  replyToEmail: text("reply_to_email"),
  updatedBy: text("updated_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("email_settings_singleton", sql`${table.id} = 'primary'`),
]);

export const emailCampaigns = pgTable("email_campaigns", {
  id: uuid("id").primaryKey().defaultRandom(),
  createdBy: text("created_by").notNull().references(() => appUsers.clerkUserId, { onDelete: "restrict" }),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  category: text("category").notNull(),
  audience: text("audience").notNull(),
  status: text("status").notNull().default("queued"),
  publicOrigin: text("public_origin"),
  recipientCount: integer("recipient_count").notNull(),
  sentCount: integer("sent_count").notNull().default(0),
  failedCount: integer("failed_count").notNull().default(0),
  suppressedCount: integer("suppressed_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("email_campaign_category_valid", sql`${table.category} IN ('service', 'marketing')`),
  check("email_campaign_audience_valid", sql`${table.audience} IN ('all_registered', 'subscribed')`),
  check("email_campaign_status_valid", sql`${table.status} IN ('queued', 'sending', 'sent', 'partial', 'failed')`),
  check("email_campaign_counts_nonnegative", sql`${table.recipientCount} >= 0 AND ${table.sentCount} >= 0 AND ${table.failedCount} >= 0 AND ${table.suppressedCount} >= 0`),
  index("email_campaigns_created_at_idx").on(table.createdAt),
]);

export const emailCampaignRecipients = pgTable("email_campaign_recipients", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id").notNull().references(() => emailCampaigns.id, { onDelete: "cascade" }),
  clerkUserId: text("clerk_user_id").references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  newsletterSubscriberId: uuid("newsletter_subscriber_id").references(() => newsletterSubscribers.id, { onDelete: "set null" }),
  email: text("email").notNull(),
  status: text("status").notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0),
  providerMessageId: text("provider_message_id"),
  lastError: text("last_error"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("email_campaign_recipient_identity_required", sql`${table.clerkUserId} IS NOT NULL OR ${table.newsletterSubscriberId} IS NOT NULL`),
  check("email_campaign_recipient_status_valid", sql`${table.status} IN ('queued', 'sent', 'failed', 'suppressed')`),
  check("email_campaign_recipient_attempts_nonnegative", sql`${table.attempts} >= 0`),
  uniqueIndex("email_campaign_recipient_account_unique").on(table.campaignId, table.clerkUserId).where(sql`${table.clerkUserId} IS NOT NULL`),
  uniqueIndex("email_campaign_recipient_newsletter_unique").on(table.campaignId, table.newsletterSubscriberId).where(sql`${table.newsletterSubscriberId} IS NOT NULL`),
  index("email_campaign_recipients_queue_idx").on(table.status, table.createdAt),
]);

export const inAppNotifications = pgTable("in_app_notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  clerkUserId: text("clerk_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  campaignId: uuid("campaign_id").references(() => emailCampaigns.id, { onDelete: "set null" }),
  announcementId: uuid("announcement_id").references(() => dashboardAnnouncements.id, { onDelete: "cascade" }),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  kind: text("kind").notNull(),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("in_app_notification_kind_valid", sql`${table.kind} IN ('service', 'marketing', 'announcement')`),
  index("in_app_notifications_user_created_idx").on(table.clerkUserId, table.createdAt),
  uniqueIndex("in_app_notifications_announcement_recipient_unique").on(table.announcementId, table.clerkUserId),
]);

export const signupEmailOtpChallenges = pgTable("signup_email_otp_challenges", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  normalizedEmail: text("normalized_email").notNull(),
  codeHash: text("code_hash").notNull(),
  requesterIpHash: text("requester_ip_hash").notNull(),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  cooldownUntil: timestamp("cooldown_until", { withTimezone: true }),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("signup_email_otp_attempts_nonnegative", sql`${table.failedAttempts} >= 0`),
  uniqueIndex("signup_email_otp_normalized_unique").on(table.normalizedEmail),
  index("signup_email_otp_expiry_idx").on(table.expiresAt),
]);

export const signupEmailOtpRateEvents = pgTable("signup_email_otp_rate_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  accountKeyHash: text("account_key_hash").notNull(),
  ipHash: text("ip_hash").notNull(),
  kind: text("kind").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("signup_email_otp_rate_kind_valid", sql`${table.kind} IN ('request', 'failed_verify')`),
  index("signup_email_otp_rate_account_created_idx").on(table.accountKeyHash, table.createdAt),
  index("signup_email_otp_rate_ip_created_idx").on(table.ipHash, table.createdAt),
]);

export const adminActivity = pgTable("admin_activity", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorUserId: text("actor_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  action: text("action").notNull(),
  targetId: text("target_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("admin_activity_created_at_idx").on(table.createdAt),
]);

export const insertEmailSettingsSchema = createInsertSchema(emailSettings).omit({ updatedAt: true });
export const insertEmailCampaignSchema = createInsertSchema(emailCampaigns).omit({ id: true, createdAt: true, updatedAt: true });
export const insertInAppNotificationSchema = createInsertSchema(inAppNotifications).omit({ id: true, createdAt: true });
export const insertSignupEmailOtpChallengeSchema = createInsertSchema(signupEmailOtpChallenges).omit({ id: true, createdAt: true });
export const insertAdminActivitySchema = createInsertSchema(adminActivity).omit({ id: true, createdAt: true });

export type EmailSetting = typeof emailSettings.$inferSelect;
export type EmailCampaign = typeof emailCampaigns.$inferSelect;
export type EmailCampaignRecipient = typeof emailCampaignRecipients.$inferSelect;
export type InAppNotification = typeof inAppNotifications.$inferSelect;
export type SignupEmailOtpChallenge = typeof signupEmailOtpChallenges.$inferSelect;
export type AdminActivity = typeof adminActivity.$inferSelect;
export type InsertEmailSettings = z.infer<typeof insertEmailSettingsSchema>;
export type InsertEmailCampaign = z.infer<typeof insertEmailCampaignSchema>;
export type InsertInAppNotification = z.infer<typeof insertInAppNotificationSchema>;
export type InsertSignupEmailOtpChallenge = z.infer<typeof insertSignupEmailOtpChallengeSchema>;
export type InsertAdminActivity = z.infer<typeof insertAdminActivitySchema>;
