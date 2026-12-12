import { boolean, check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const appUserRoles = ["user", "project_owner", "admin", "super_admin"] as const;
export const appUserStatuses = ["active", "suspended"] as const;

/** Application-owned user accounts and authorization state. */
export const appUsers = pgTable("app_users", {
  clerkUserId: text("clerk_user_id").primaryKey(),
  internalUserId: uuid("internal_user_id").notNull().defaultRandom(),
  email: text("email"),
  normalizedEmail: text("normalized_email"),
  passwordHash: text("password_hash"),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  countryName: text("country_name"),
  countryCode: text("country_code"),
  marketingSubscribed: boolean("marketing_subscribed").notNull().default(false),
  marketingSubscribedAt: timestamp("marketing_subscribed_at", { withTimezone: true }),
  role: text("role", { enum: appUserRoles }).notNull().default("user"),
  projectDeskAccess: boolean("project_desk_access").notNull().default(false),
  status: text("status", { enum: appUserStatuses }).notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("app_users_role_valid", sql`${table.role} IN ('user', 'project_owner', 'admin', 'super_admin')`),
  check("app_users_status_valid", sql`${table.status} IN ('active', 'suspended')`),
  check("app_users_country_code_valid", sql`${table.countryCode} IS NULL OR ${table.countryCode} ~ '^[A-Z]{2}$'`),
  uniqueIndex("app_users_internal_user_id_unique").on(table.internalUserId),
  uniqueIndex("app_users_normalized_email_unique")
    .on(table.normalizedEmail)
    .where(sql`${table.normalizedEmail} IS NOT NULL`),
  index("app_users_verified_created_idx").on(table.createdAt).where(sql`${table.emailVerifiedAt} IS NOT NULL`),
]);

export const appSessions = pgTable("app_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  ipHash: text("ip_hash"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("app_sessions_token_hash_unique").on(table.tokenHash),
  index("app_sessions_user_id_idx").on(table.userId),
  index("app_sessions_expires_at_idx").on(table.expiresAt),
]);

export const passwordResetOtpChallenges = pgTable("password_reset_otp_challenges", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  normalizedEmail: text("normalized_email").notNull(),
  codeHash: text("code_hash").notNull(),
  requesterIpHash: text("requester_ip_hash").notNull(),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  cooldownUntil: timestamp("cooldown_until", { withTimezone: true }),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("password_reset_otp_attempts_nonnegative", sql`${table.failedAttempts} >= 0`),
  uniqueIndex("password_reset_otp_normalized_unique").on(table.normalizedEmail),
  index("password_reset_otp_expiry_idx").on(table.expiresAt),
]);

export const insertAppUserSchema = createInsertSchema(appUsers).omit({ internalUserId: true, createdAt: true, updatedAt: true });
export type InsertAppUser = z.infer<typeof insertAppUserSchema>;
export type AppUser = typeof appUsers.$inferSelect;
export type AppSession = typeof appSessions.$inferSelect;
export type PasswordResetOtpChallenge = typeof passwordResetOtpChallenges.$inferSelect;
