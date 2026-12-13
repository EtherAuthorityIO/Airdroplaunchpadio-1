import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { appUsers } from "./auth-user";
import { projects } from "./project-desk";

export const projectPricingPlans = pgTable("project_pricing_plans", {
  planNumber: integer("plan_number").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  priceUsd: numeric("price_usd", { precision: 12, scale: 2, mode: "string" }),
  isActive: boolean("is_active").notNull().default(false),
  displayOrder: integer("display_order").notNull(),
  updatedBy: text("updated_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("project_pricing_plan_number_valid", sql`${table.planNumber} BETWEEN 1 AND 6`),
  check("project_pricing_plan_price_valid", sql`${table.priceUsd} IS NULL OR ${table.priceUsd} > 0`),
  check("project_pricing_plan_active_price_required", sql`NOT ${table.isActive} OR ${table.priceUsd} IS NOT NULL`),
  index("project_pricing_plans_active_order_idx").on(table.isActive, table.displayOrder),
]);

export const projectPaymentMethods = pgTable("project_payment_methods", {
  id: uuid("id").primaryKey().defaultRandom(),
  label: text("label").notNull(),
  networkId: text("network_id").notNull(),
  currencySymbol: text("currency_symbol").notNull(),
  assetType: text("asset_type").notNull().default("native"),
  tokenContractAddress: text("token_contract_address"),
  tokenDecimals: integer("token_decimals").notNull().default(18),
  receivingAddress: text("receiving_address").notNull(),
  instructions: text("instructions"),
  isActive: boolean("is_active").notNull().default(false),
  updatedBy: text("updated_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("project_payment_method_asset_type_valid", sql`${table.assetType} IN ('native', 'token')`),
  check("project_payment_method_decimals_valid", sql`${table.tokenDecimals} BETWEEN 0 AND 36`),
  check("project_payment_method_token_address_valid", sql`(${table.assetType} = 'native' AND ${table.tokenContractAddress} IS NULL) OR (${table.assetType} = 'token' AND ${table.tokenContractAddress} IS NOT NULL)`),
  index("project_payment_methods_active_network_idx").on(table.isActive, table.networkId),
]);

export const projectPlanPaymentAmounts = pgTable("project_plan_payment_amounts", {
  planNumber: integer("plan_number").notNull().references(() => projectPricingPlans.planNumber, { onDelete: "cascade" }),
  paymentMethodId: uuid("payment_method_id").notNull().references(() => projectPaymentMethods.id, { onDelete: "cascade" }),
  tokenAmount: numeric("token_amount", { precision: 78, scale: 36, mode: "string" }).notNull(),
  updatedBy: text("updated_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("project_plan_payment_amounts_plan_method_unique").on(table.planNumber, table.paymentMethodId),
  check("project_plan_payment_amount_positive", sql`${table.tokenAmount} > 0`),
]);

export const projectPayments = pgTable("project_payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  receiptNumber: text("receipt_number").notNull(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "restrict" }),
  ownerUserId: text("owner_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "restrict" }),
  planNumber: integer("plan_number").notNull().references(() => projectPricingPlans.planNumber, { onDelete: "restrict" }),
  planNameSnapshot: text("plan_name_snapshot").notNull(),
  paymentMethodId: uuid("payment_method_id").notNull().references(() => projectPaymentMethods.id, { onDelete: "restrict" }),
  paymentMethodLabelSnapshot: text("payment_method_label_snapshot").notNull(),
  usdAmount: numeric("usd_amount", { precision: 12, scale: 2, mode: "string" }).notNull(),
  tokenAmount: numeric("token_amount", { precision: 78, scale: 36, mode: "string" }).notNull(),
  networkId: text("network_id").notNull(),
  currencySymbol: text("currency_symbol").notNull(),
  assetType: text("asset_type").notNull(),
  tokenContractAddress: text("token_contract_address"),
  tokenDecimals: integer("token_decimals").notNull().default(18),
  receivingAddress: text("receiving_address").notNull(),
  transactionHash: text("transaction_hash").notNull(),
  normalizedTransactionHash: text("normalized_transaction_hash").notNull(),
  proofObjectPath: text("proof_object_path"),
  status: text("status").notNull().default("submitted"),
  verificationType: text("verification_type"),
  verificationDetails: jsonb("verification_details").$type<Record<string, string | number | boolean | null>>(),
  verifiedBy: text("verified_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  verificationReason: text("verification_reason"),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("project_payments_receipt_unique").on(table.receiptNumber),
  uniqueIndex("project_payments_network_hash_unique").on(table.networkId, table.normalizedTransactionHash),
  uniqueIndex("project_payments_one_active_per_project_unique")
    .on(table.projectId)
    .where(sql`${table.status} IN ('submitted', 'manual_review', 'confirmed')`),
  check("project_payment_status_valid", sql`${table.status} IN ('submitted', 'confirmed', 'rejected', 'manual_review')`),
  check("project_payment_verification_type_valid", sql`${table.verificationType} IS NULL OR ${table.verificationType} IN ('chain', 'manual')`),
  check("project_payment_asset_type_valid", sql`${table.assetType} IN ('native', 'token')`),
  check("project_payment_decimals_valid", sql`${table.tokenDecimals} BETWEEN 0 AND 36`),
  check("project_payment_amounts_positive", sql`${table.usdAmount} > 0 AND ${table.tokenAmount} > 0`),
  index("project_payments_owner_submitted_idx").on(table.ownerUserId, table.submittedAt),
  index("project_payments_project_submitted_idx").on(table.projectId, table.submittedAt),
  index("project_payments_status_submitted_idx").on(table.status, table.submittedAt),
]);

export const projectPaymentAuditEvents = pgTable("project_payment_audit_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  paymentId: uuid("payment_id").notNull().references(() => projectPayments.id, { onDelete: "restrict" }),
  actorUserId: text("actor_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  action: text("action").notNull(),
  details: jsonb("details").$type<Record<string, string | number | boolean | null>>().notNull().default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("project_payment_audit_action_valid", sql`${table.action} IN ('payment_submitted', 'chain_verified', 'manual_verified', 'payment_rejected', 'verification_unavailable')`),
  index("project_payment_audit_payment_created_idx").on(table.paymentId, table.createdAt),
]);

export type ProjectPricingPlan = typeof projectPricingPlans.$inferSelect;
export type ProjectPaymentMethod = typeof projectPaymentMethods.$inferSelect;
export type ProjectPlanPaymentAmount = typeof projectPlanPaymentAmounts.$inferSelect;
export type ProjectPayment = typeof projectPayments.$inferSelect;
export type ProjectPaymentAuditEvent = typeof projectPaymentAuditEvents.$inferSelect;
