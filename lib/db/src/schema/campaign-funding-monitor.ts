import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { projectCampaigns } from "./project-desk";

export const campaignFundingMonitorStatuses = [
  "not_configured",
  "connected",
  "low",
  "exhausted",
  "read_failed",
] as const;

export const campaignGasFundingStatuses = [
  "not_applicable",
  "unknown",
  "sufficient",
  "required",
] as const;

export const campaignFundingMonitor = pgTable("campaign_funding_monitor", {
  campaignId: uuid("campaign_id").primaryKey()
    .references(() => projectCampaigns.id, { onDelete: "cascade" }),
  totalDepositedTokens: numeric("total_deposited_tokens", { precision: 78, scale: 18 }),
  totalAllocatedTokens: numeric("total_allocated_tokens", { precision: 78, scale: 18 }).notNull().default("0"),
  totalDistributedTokens: numeric("total_distributed_tokens", { precision: 78, scale: 18 }).notNull().default("0"),
  currentContractTokenBalance: numeric("current_contract_token_balance", { precision: 78, scale: 18 }),
  reservedTokenBalance: numeric("reserved_token_balance", { precision: 78, scale: 18 }).notNull().default("0"),
  remainingTokenBalance: numeric("remaining_token_balance", { precision: 78, scale: 18 }),
  estimatedRemainingParticipants: numeric("estimated_remaining_participants", { precision: 78, scale: 0 }),
  balanceStatus: text("balance_status").notNull().default("not_configured"),
  gasFundingStatus: text("gas_funding_status").notNull().default("not_applicable"),
  lastAlertBalanceStatus: text("last_alert_balance_status").notNull().default("none"),
  gasAlertActive: boolean("gas_alert_active").notNull().default(false),
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("campaign_funding_monitor_balance_status_valid", sql`${table.balanceStatus} IN ('not_configured', 'connected', 'low', 'exhausted', 'read_failed')`),
  check("campaign_funding_monitor_gas_status_valid", sql`${table.gasFundingStatus} IN ('not_applicable', 'unknown', 'sufficient', 'required')`),
  check("campaign_funding_monitor_alert_status_valid", sql`${table.lastAlertBalanceStatus} IN ('none', 'low', 'exhausted')`),
  index("campaign_funding_monitor_status_idx").on(table.balanceStatus, table.updatedAt),
]);

export type CampaignFundingMonitor = typeof campaignFundingMonitor.$inferSelect;
