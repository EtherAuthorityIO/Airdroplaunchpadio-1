import { sql } from "drizzle-orm";
import {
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

export const newsletterSubscribers = pgTable("newsletter_subscribers", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  canonicalEmail: text("canonical_email").notNull(),
  status: text("status").notNull().default("pending"),
  consentedAt: timestamp("consented_at", { withTimezone: true }).notNull().defaultNow(),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  confirmationVersion: integer("confirmation_version").notNull().default(1),
  confirmationExpiresAt: timestamp("confirmation_expires_at", { withTimezone: true }),
  unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("newsletter_subscriber_status_valid", sql`${table.status} IN ('pending', 'active', 'deactivated', 'unsubscribed', 'removed')`),
  check("newsletter_confirmation_version_positive", sql`${table.confirmationVersion} > 0`),
  uniqueIndex("newsletter_subscribers_canonical_email_unique").on(table.canonicalEmail),
  index("newsletter_subscribers_status_created_idx").on(table.status, table.createdAt),
  index("newsletter_subscribers_confirmation_expiry_idx").on(table.confirmationExpiresAt),
]);

export const newsletterSubscriptionEvents = pgTable("newsletter_subscription_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  subscriberId: uuid("subscriber_id").references(() => newsletterSubscribers.id, { onDelete: "set null" }),
  email: text("email").notNull(),
  canonicalEmailHash: text("canonical_email_hash").notNull(),
  action: text("action").notNull(),
  actorUserId: text("actor_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("newsletter_event_action_valid", sql`${table.action} IN ('requested', 'confirmed', 'unsubscribed', 'admin_activated', 'admin_deactivated', 'admin_removed')`),
  index("newsletter_events_action_created_idx").on(table.action, table.createdAt),
  index("newsletter_events_hash_created_idx").on(table.canonicalEmailHash, table.createdAt),
]);

export const newsletterSuppressions = pgTable("newsletter_suppressions", {
  id: uuid("id").primaryKey().defaultRandom(),
  canonicalEmailHash: text("canonical_email_hash").notNull(),
  reason: text("reason").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("newsletter_suppression_reason_valid", sql`${table.reason} IN ('unsubscribed', 'admin_removed')`),
  uniqueIndex("newsletter_suppressions_email_hash_unique").on(table.canonicalEmailHash),
]);

export const newsletterDeliveryJobs = pgTable("newsletter_delivery_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  subscriberId: uuid("subscriber_id").notNull().references(() => newsletterSubscribers.id, { onDelete: "cascade" }),
  confirmationVersion: integer("confirmation_version").notNull(),
  publicOrigin: text("public_origin").notNull(),
  status: text("status").notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
  providerMessageId: text("provider_message_id"),
  lastError: text("last_error"),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("newsletter_delivery_status_valid", sql`${table.status} IN ('queued', 'sending', 'accepted', 'failed')`),
  check("newsletter_delivery_attempts_nonnegative", sql`${table.attempts} >= 0`),
  check("newsletter_delivery_version_positive", sql`${table.confirmationVersion} > 0`),
  uniqueIndex("newsletter_delivery_subscriber_version_unique").on(table.subscriberId, table.confirmationVersion),
  index("newsletter_delivery_queue_idx").on(table.status, table.nextAttemptAt, table.createdAt),
]);

export const newsletterRateEvents = pgTable("newsletter_rate_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  emailHash: text("email_hash").notNull(),
  ipHash: text("ip_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("newsletter_rate_email_created_idx").on(table.emailHash, table.createdAt),
  index("newsletter_rate_ip_created_idx").on(table.ipHash, table.createdAt),
]);

export const insertNewsletterSubscriberSchema = createInsertSchema(newsletterSubscribers).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type NewsletterSubscriber = typeof newsletterSubscribers.$inferSelect;
export type NewsletterSubscriptionEvent = typeof newsletterSubscriptionEvents.$inferSelect;
export type NewsletterDeliveryJob = typeof newsletterDeliveryJobs.$inferSelect;
export type InsertNewsletterSubscriber = z.infer<typeof insertNewsletterSubscriberSchema>;
