import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { appUsers } from "./auth-user";
import { projectCampaigns, projects } from "./project-desk";

export const communityVotingCampaignStatuses = [
  "draft",
  "review_pending",
  "changes_requested",
  "approved",
  "rejected",
] as const;

export const communityVotingCampaigns = pgTable("community_voting_campaigns", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "restrict" }),
  ownerUserId: text("owner_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "restrict" }),
  status: text("status").notNull().default("draft"),
  startsAt: timestamp("starts_at", { withTimezone: true }),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  rewardCampaignId: uuid("reward_campaign_id").references(() => projectCampaigns.id, { onDelete: "set null" }),
  rewardConfigurationRequired: boolean("reward_configuration_required").notNull().default(true),
  legacyMinimumParticipation: integer("minimum_participation"),
  legacyPositiveVoteTarget: integer("positive_vote_target").notNull().default(10000),
  rewardAllocation: text("reward_allocation").notNull().default("0"),
  rewardPerVote: text("reward_per_vote").notNull().default("0"),
  rewardTokenAddress: text("reward_token_address"),
  rewardFundingWallet: text("reward_funding_wallet"),
  rewardTokenDecimals: integer("reward_token_decimals"),
  rewardAllocationRaw: text("reward_allocation_raw"),
  rewardPerVoteRaw: text("reward_per_vote_raw"),
  maxRewardedVotes: integer("max_rewarded_votes"),
  finalizedAt: timestamp("finalized_at", { withTimezone: true }),
  finalResult: text("final_result"),
  isEnabled: boolean("is_enabled").notNull().default(false),
  isPubliclyVisible: boolean("is_publicly_visible").notNull().default(false),
  displayOrder: integer("display_order").notNull().default(0),
  contractConfigTxHash: text("contract_config_tx_hash"),
  contractConfiguredAt: timestamp("contract_configured_at", { withTimezone: true }),
  closureReason: text("closure_reason"),
  reviewReason: text("review_reason"),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  reviewedBy: text("reviewed_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check(
    "community_voting_campaign_status_valid",
    sql`${table.status} IN ('draft', 'review_pending', 'changes_requested', 'approved', 'rejected')`,
  ),
  check(
    "community_voting_campaign_window_valid",
    sql`${table.startsAt} IS NULL OR ${table.endsAt} IS NULL OR ${table.endsAt} > ${table.startsAt}`,
  ),
  check("community_voting_campaign_minimum_positive", sql`${table.legacyMinimumParticipation} IS NULL OR ${table.legacyMinimumParticipation} > 0`),
  check("community_voting_campaign_target_positive", sql`${table.legacyPositiveVoteTarget} > 0`),
  check("community_voting_campaign_reward_allocation_valid", sql`${table.rewardAllocation} ~ '^[0-9]+(\\.[0-9]{1,18})?$'`),
  check("community_voting_campaign_reward_per_vote_valid", sql`${table.rewardPerVote} ~ '^[0-9]+(\\.[0-9]{1,18})?$'`),
  check("community_voting_campaign_reward_token_decimals_valid", sql`${table.rewardTokenDecimals} IS NULL OR ${table.rewardTokenDecimals} BETWEEN 0 AND 18`),
  check("community_voting_campaign_reward_raw_amounts_valid", sql`(${table.rewardAllocationRaw} IS NULL AND ${table.rewardPerVoteRaw} IS NULL AND ${table.rewardTokenAddress} IS NULL AND ${table.rewardFundingWallet} IS NULL AND ${table.rewardTokenDecimals} IS NULL) OR (${table.rewardAllocationRaw} IS NOT NULL AND ${table.rewardPerVoteRaw} IS NOT NULL AND ${table.rewardTokenAddress} IS NOT NULL AND ${table.rewardFundingWallet} IS NOT NULL AND ${table.rewardTokenDecimals} IS NOT NULL AND ${table.rewardAllocationRaw} ~ '^[0-9]+$' AND ${table.rewardPerVoteRaw} ~ '^[0-9]+$')`),
  check("community_voting_campaign_max_rewarded_votes_positive", sql`${table.maxRewardedVotes} IS NULL OR ${table.maxRewardedVotes} > 0`),
  check("community_voting_campaign_final_result_valid", sql`${table.finalResult} IS NULL OR ${table.finalResult} IN ('approved', 'rejected')`),
  check("community_voting_campaign_final_result_timestamp", sql`${table.finalResult} IS NULL OR ${table.finalizedAt} IS NOT NULL`),
  check("community_voting_campaign_closure_reason_valid", sql`${table.closureReason} IS NULL OR ${table.closureReason} IN ('duration_elapsed', 'reward_pool_exhausted', 'underfunded', 'admin_paused')`),
  check("community_voting_campaign_display_order_nonnegative", sql`${table.displayOrder} >= 0`),
  uniqueIndex("community_voting_campaign_project_unique").on(table.projectId),
  uniqueIndex("community_voting_campaign_contract_config_tx_unique")
    .on(table.contractConfigTxHash)
    .where(sql`${table.contractConfigTxHash} IS NOT NULL`),
  index("community_voting_campaign_public_idx").on(table.isPubliclyVisible, table.isEnabled, table.status, table.startsAt, table.endsAt),
  index("community_voting_campaign_owner_idx").on(table.ownerUserId, table.updatedAt),
]);

export const communityVotingSettings = pgTable("community_voting_settings", {
  id: text("id").primaryKey().default("primary"),
  contractAddress: text("contract_address"),
  authorizerAddress: text("authorizer_address"),
  firstBlock: bigint("first_block", { mode: "number" }),
  lastIndexedBlock: bigint("last_indexed_block", { mode: "number" }).notNull().default(0),
  isEnabled: boolean("is_enabled").notNull().default(false),
  requireRewardCampaignForNewListings: boolean("require_reward_campaign_for_new_listings").notNull().default(true),
  updatedBy: text("updated_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("community_voting_settings_singleton", sql`${table.id} = 'primary'`),
  check("community_voting_settings_first_block_nonnegative", sql`${table.firstBlock} IS NULL OR ${table.firstBlock} >= 0`),
  check("community_voting_settings_last_block_nonnegative", sql`${table.lastIndexedBlock} >= 0`),
]);

export const communityVotingWalletChallenges = pgTable("community_voting_wallet_challenges", {
  id: uuid("id").primaryKey().defaultRandom(),
  clerkUserId: text("clerk_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  walletAddress: text("wallet_address").notNull(),
  purpose: text("purpose").notNull().default("vote"),
  campaignId: uuid("campaign_id").references(() => communityVotingCampaigns.id, { onDelete: "cascade" }),
  message: text("message").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("community_voting_wallet_challenge_purpose_valid", sql`${table.purpose} IN ('vote', 'gas_account')`),
  index("community_voting_wallet_challenge_user_idx").on(table.clerkUserId, table.createdAt),
  index("community_voting_wallet_challenge_expiry_idx").on(table.expiresAt),
]);

export const communityVotingWalletLinks = pgTable("community_voting_wallet_links", {
  id: uuid("id").primaryKey().defaultRandom(),
  clerkUserId: text("clerk_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  walletAddress: text("wallet_address").notNull(),
  walletIdentity: text("wallet_identity").notNull(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  uniqueIndex("community_voting_wallet_link_user_unique").on(table.clerkUserId),
  uniqueIndex("community_voting_wallet_link_identity_unique").on(table.walletIdentity),
  index("community_voting_wallet_link_verified_idx").on(table.verifiedAt),
]);

export const communityVotingVoteSubmissions = pgTable("community_voting_vote_submissions", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id").notNull().references(() => communityVotingCampaigns.id, { onDelete: "restrict" }),
  clerkUserId: text("clerk_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  walletAddress: text("wallet_address").notNull(),
  walletIdentity: text("wallet_identity").notNull(),
  choice: text("choice").notNull(),
  transactionHash: text("transaction_hash").notNull(),
  status: text("status").notNull().default("pending"),
  failureReason: text("failure_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
}, (table) => [
  check("community_voting_vote_submission_choice_valid", sql`${table.choice} IN ('yes', 'no')`),
  check("community_voting_vote_submission_status_valid", sql`${table.status} IN ('pending', 'confirmed', 'failed')`),
  uniqueIndex("community_voting_vote_submission_transaction_unique").on(table.transactionHash),
  uniqueIndex("community_voting_vote_submission_active_user_unique")
    .on(table.campaignId, table.clerkUserId)
    .where(sql`${table.status} IN ('pending', 'confirmed')`),
  uniqueIndex("community_voting_vote_submission_active_wallet_unique")
    .on(table.campaignId, table.walletIdentity)
    .where(sql`${table.status} IN ('pending', 'confirmed')`),
  index("community_voting_vote_submission_campaign_idx").on(table.campaignId, table.createdAt),
]);

export const communityVotingVotePermits = pgTable("community_voting_vote_permits", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id").notNull().references(() => communityVotingCampaigns.id, { onDelete: "restrict" }),
  clerkUserId: text("clerk_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  walletIdentity: text("wallet_identity").notNull(),
  choice: text("choice").notNull(),
  deadline: timestamp("deadline", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("community_voting_vote_permit_choice_valid", sql`${table.choice} IN ('yes', 'no')`),
  index("community_voting_vote_permit_user_idx").on(table.campaignId, table.clerkUserId, table.deadline),
]);

export const communityVotingVotes = pgTable("community_voting_votes", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id").notNull().references(() => communityVotingCampaigns.id, { onDelete: "restrict" }),
  clerkUserId: text("clerk_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  walletAddress: text("wallet_address").notNull(),
  walletIdentity: text("wallet_identity").notNull(),
  choice: text("choice").notNull(),
  transactionHash: text("transaction_hash").notNull(),
  logIndex: integer("log_index").notNull(),
  blockNumber: bigint("block_number", { mode: "number" }).notNull(),
  blockHash: text("block_hash").notNull(),
  rewardTokenAddress: text("reward_token_address"),
  rewardAmountRaw: text("reward_amount_raw"),
  gasPayerAddress: text("gas_payer_address"),
  gasUsed: bigint("gas_used", { mode: "number" }),
  effectiveGasPriceWei: text("effective_gas_price_wei"),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("community_voting_vote_choice_valid", sql`${table.choice} IN ('yes', 'no')`),
  uniqueIndex("community_voting_vote_campaign_user_unique").on(table.campaignId, table.clerkUserId),
  uniqueIndex("community_voting_vote_campaign_wallet_unique").on(table.campaignId, table.walletIdentity),
  uniqueIndex("community_voting_vote_chain_log_unique").on(table.transactionHash, table.logIndex),
  index("community_voting_vote_campaign_choice_idx").on(table.campaignId, table.choice, table.blockNumber),
  index("community_voting_vote_user_history_idx").on(table.clerkUserId, table.confirmedAt),
]);

export const communityVotingGasAccounts = pgTable("community_voting_gas_accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id").notNull().references(() => communityVotingCampaigns.id, { onDelete: "restrict" }),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "restrict" }),
  ownerUserId: text("owner_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "restrict" }),
  walletAddress: text("wallet_address").notNull(),
  walletIdentity: text("wallet_identity").notNull(),
  currentBalanceWei: text("current_balance_wei").notNull().default("0"),
  balanceStatus: text("balance_status").notNull().default("unknown"),
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("community_voting_gas_balance_valid", sql`${table.currentBalanceWei} ~ '^[0-9]+$'`),
  check("community_voting_gas_balance_status_valid", sql`${table.balanceStatus} IN ('unknown', 'funded', 'empty', 'read_failed')`),
  uniqueIndex("community_voting_gas_account_campaign_unique").on(table.campaignId),
  uniqueIndex("community_voting_gas_account_wallet_unique").on(table.walletIdentity),
  index("community_voting_gas_account_project_idx").on(table.projectId, table.updatedAt),
]);

export const communityVotingGasTransactions = pgTable("community_voting_gas_transactions", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id").notNull().references(() => communityVotingCampaigns.id, { onDelete: "restrict" }),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "restrict" }),
  transactionHash: text("transaction_hash").notNull(),
  kind: text("kind").notNull(),
  walletAddress: text("wallet_address").notNull(),
  nativeAmountWei: text("native_amount_wei").notNull().default("0"),
  tokenAmountRaw: text("token_amount_raw"),
  gasUsed: bigint("gas_used", { mode: "number" }),
  effectiveGasPriceWei: text("effective_gas_price_wei"),
  blockNumber: bigint("block_number", { mode: "number" }).notNull(),
  blockHash: text("block_hash").notNull(),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("community_voting_gas_transaction_kind_valid", sql`${table.kind} IN ('top_up', 'vote', 'owner_approval', 'reward_return')`),
  check("community_voting_gas_transaction_amount_valid", sql`${table.nativeAmountWei} ~ '^[0-9]+$'`),
  check("community_voting_gas_transaction_token_amount_valid", sql`${table.tokenAmountRaw} IS NULL OR ${table.tokenAmountRaw} ~ '^[0-9]+$'`),
  uniqueIndex("community_voting_gas_transaction_hash_unique").on(table.transactionHash),
  index("community_voting_gas_transaction_campaign_idx").on(table.campaignId, table.confirmedAt),
]);

export const communityVotingAdminWorkItems = pgTable("community_voting_admin_work_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id").notNull().references(() => communityVotingCampaigns.id, { onDelete: "restrict" }),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "restrict" }),
  kind: text("kind").notNull().default("campaign_closed"),
  status: text("status").notNull().default("pending"),
  closedAt: timestamp("closed_at", { withTimezone: true }).notNull(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  resolvedBy: text("resolved_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  resolutionNote: text("resolution_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("community_voting_admin_work_kind_valid", sql`${table.kind} = 'campaign_closed'`),
  check("community_voting_admin_work_status_valid", sql`${table.status} IN ('pending', 'in_review', 'resolved')`),
  check("community_voting_admin_work_resolution_valid", sql`(${table.status} = 'resolved') = (${table.resolvedAt} IS NOT NULL)`),
  uniqueIndex("community_voting_admin_work_campaign_kind_unique").on(table.campaignId, table.kind),
  index("community_voting_admin_work_queue_idx").on(table.status, table.closedAt),
]);

export const communityVotingAuditLogs = pgTable("community_voting_audit_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id").references(() => communityVotingCampaigns.id, { onDelete: "set null" }),
  actorUserId: text("actor_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  action: text("action").notNull(),
  reason: text("reason"),
  details: jsonb("details").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("community_voting_audit_campaign_idx").on(table.campaignId, table.createdAt),
  index("community_voting_audit_actor_idx").on(table.actorUserId, table.createdAt),
]);

export type CommunityVotingCampaign = typeof communityVotingCampaigns.$inferSelect;
export type CommunityVotingSettings = typeof communityVotingSettings.$inferSelect;
export type CommunityVotingWalletLink = typeof communityVotingWalletLinks.$inferSelect;
export type CommunityVotingVoteSubmission = typeof communityVotingVoteSubmissions.$inferSelect;
export type CommunityVotingVote = typeof communityVotingVotes.$inferSelect;
