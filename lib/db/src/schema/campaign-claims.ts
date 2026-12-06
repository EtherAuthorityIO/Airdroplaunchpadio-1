import { sql } from "drizzle-orm";
import {
  check,
  index,
  jsonb,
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

export const campaignClaimAttemptStatuses = [
  "awaiting_signature",
  "submitted",
  "verifying",
  "verified",
  "failed",
  "cancelled",
] as const;

export const campaignClaimTaskStatuses = ["reserved", "claimed", "released"] as const;

export type CampaignClaimTaskSnapshot = {
  taskId: string;
  completionId: string;
  rewardAmount: string;
};

export const campaignClaimAttempts = pgTable("campaign_claim_attempts", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id").notNull().references(() => projectCampaigns.id, { onDelete: "cascade" }),
  clerkUserId: text("clerk_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  networkId: text("network_id").notNull(),
  walletAddress: text("wallet_address").notNull(),
  walletIdentity: text("wallet_identity").notNull(),
  attemptNumber: smallint("attempt_number").notNull(),
  taskSnapshot: jsonb("task_snapshot").$type<CampaignClaimTaskSnapshot[]>().notNull(),
  rewardAmount: numeric("reward_amount", { precision: 78, scale: 18 }).notNull(),
  tokenSymbol: text("token_symbol").notNull(),
  gasPayer: text("gas_payer").notNull(),
  status: text("status").notNull().default("awaiting_signature"),
  transactionHash: text("transaction_hash"),
  failureCode: text("failure_code"),
  failureMessage: text("failure_message"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
}, (table) => [
  check("campaign_claim_attempt_number_valid", sql`${table.attemptNumber} BETWEEN 1 AND 2`),
  check("campaign_claim_attempt_status_valid", sql`${table.status} IN ('awaiting_signature', 'submitted', 'verifying', 'verified', 'failed', 'cancelled')`),
  check("campaign_claim_gas_payer_valid", sql`${table.gasPayer} IN ('project_owner', 'user')`),
  uniqueIndex("campaign_claim_wallet_attempt_unique").on(
    table.campaignId,
    table.networkId,
    table.walletIdentity,
    table.attemptNumber,
  ),
  uniqueIndex("campaign_claim_transaction_unique").on(table.networkId, table.transactionHash)
    .where(sql`${table.transactionHash} IS NOT NULL`),
  index("campaign_claim_user_campaign_idx").on(table.clerkUserId, table.campaignId, table.createdAt),
  index("campaign_claim_created_idx").on(table.createdAt),
  index("campaign_claim_verified_at_idx").on(table.verifiedAt).where(sql`${table.status} = 'verified' AND ${table.transactionHash} IS NOT NULL`),
]);

export const campaignClaimTaskItems = pgTable("campaign_claim_task_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  attemptId: uuid("attempt_id").notNull().references(() => campaignClaimAttempts.id, { onDelete: "cascade" }),
  completionId: uuid("completion_id").notNull().references(() => campaignTaskCompletions.id, { onDelete: "cascade" }),
  taskId: uuid("task_id").notNull(),
  rewardAmount: numeric("reward_amount", { precision: 78, scale: 18 }).notNull(),
  status: text("status").notNull().default("reserved"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("campaign_claim_task_status_valid", sql`${table.status} IN ('reserved', 'claimed', 'released')`),
  uniqueIndex("campaign_claim_attempt_completion_unique").on(table.attemptId, table.completionId),
  uniqueIndex("campaign_claim_completion_active_unique").on(table.completionId)
    .where(sql`${table.status} IN ('reserved', 'claimed')`),
  index("campaign_claim_task_attempt_idx").on(table.attemptId, table.status),
]);

export type CampaignClaimAttempt = typeof campaignClaimAttempts.$inferSelect;
export type CampaignClaimTaskItem = typeof campaignClaimTaskItems.$inferSelect;
