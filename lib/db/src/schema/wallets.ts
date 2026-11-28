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
import { appUsers } from "./auth-user";

export const userWallets = pgTable("user_wallets", {
  id: uuid("id").primaryKey().defaultRandom(),
  clerkUserId: text("clerk_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  networkId: text("network_id").notNull(),
  address: text("address").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("user_wallets_owner_network_unique").on(table.clerkUserId, table.networkId),
  index("user_wallets_owner_idx").on(table.clerkUserId),
]);

export const walletAddressOtpChallenges = pgTable("wallet_address_otp_challenges", {
  id: uuid("id").primaryKey().defaultRandom(),
  clerkUserId: text("clerk_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  networkId: text("network_id").notNull(),
  pendingAddress: text("pending_address").notNull(),
  codeHash: text("code_hash").notNull(),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  requestCount: integer("request_count").notNull().default(1),
  requestWindowStartedAt: timestamp("request_window_started_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  resendAvailableAt: timestamp("resend_available_at", { withTimezone: true }).notNull(),
  cooldownUntil: timestamp("cooldown_until", { withTimezone: true }),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("wallet_address_otp_failed_attempts_nonnegative", sql`${table.failedAttempts} >= 0`),
  check("wallet_address_otp_request_count_positive", sql`${table.requestCount} > 0`),
  uniqueIndex("wallet_address_otp_owner_network_unique").on(table.clerkUserId, table.networkId),
  index("wallet_address_otp_expiry_idx").on(table.expiresAt),
]);

export type UserWallet = typeof userWallets.$inferSelect;
export type WalletAddressOtpChallenge = typeof walletAddressOtpChallenges.$inferSelect;
