import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  numeric,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsers } from "./auth-user";

export const projectOwnerRequestStatuses = ["pending", "approved", "rejected"] as const;
export const projectStatuses = ["draft", "review_pending", "changes_requested", "approved", "rejected"] as const;
export const projectCampaignStatuses = ["draft", "review_pending", "approved", "rejected"] as const;
export const publicProjectStatuses = ["upcoming", "running", "inactive", "completed"] as const;
export const projectReviewStages = ["submitted", "under_verification"] as const;

export type ProjectSocialLink = { label: string; url: string };
export type ProjectDocumentRole = "whitepaper" | "roadmap" | "pitch_deck" | "tokenomics" | "audit" | "supporting" | "other";
export type ProjectDocument = { id: string; fileName: string; objectPath: string; size: number; role?: ProjectDocumentRole };
export type ProjectPublicSnapshot = {
  name: string;
  description: string;
  companyName: string | null;
  companyRegistrationCountry: string | null;
  companyWebsite: string | null;
  companyProfile: string | null;
  category: string | null;
  projectType: string | null;
  projectLaunchInfo: string | null;
  aboutProject: string | null;
  projectVision: string | null;
  projectMission: string | null;
  problemBeingSolved: string | null;
  projectSolution: string | null;
  mainFeatures: string | null;
  productUtility: string | null;
  ecosystemInformation: string | null;
  developmentStage: string | null;
  targetAudience: string | null;
  logoPath: string | null;
  bannerPath: string | null;
  projectImages: string[];
  projectDocuments: ProjectDocument[];
  tokenLogoPath: string | null;
  tokenName: string;
  tokenSymbol: string;
  tokenDetails: string;
  tokenTotalSupply: string | null;
  tokenUtility: string | null;
  tokenDistribution: string | null;
  tokenLaunchInfo: string | null;
  tokenDeployed: boolean;
  tokenContractAddress: string | null;
  network: string;
  smartContractDetails: string;
  website: string | null;
  documentationUrl: string | null;
  socialLinks: ProjectSocialLink[];
  ownerRepresentativeName: string | null;
  ownerContactEmail: string | null;
  ownerTelegramHandle: string | null;
  additionalInformation: string | null;
};
export type CampaignTaskConfig = {
  id: string;
  type: string;
  name: string;
  instructions: string;
  url: string | null;
  rewardAmount: string;
  required: boolean;
};

export const projectOwnerRequests = pgTable("project_owner_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  applicantUserId: text("applicant_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  message: text("message"),
  status: text("status").notNull().default("pending"),
  reviewReason: text("review_reason"),
  reviewedBy: text("reviewed_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("project_owner_request_status_valid", sql`${table.status} IN ('pending', 'approved', 'rejected')`),
  uniqueIndex("project_owner_request_one_pending_idx").on(table.applicantUserId).where(sql`${table.status} = 'pending'`),
  index("project_owner_requests_created_idx").on(table.createdAt),
]);

export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerUserId: text("owner_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "restrict" }),
  name: text("name").notNull(),
  description: text("description").notNull(),
  companyName: text("company_name"),
  companyRegistrationCountry: text("company_registration_country"),
  companyRegistrationNumber: text("company_registration_number"),
  companyWebsite: text("company_website"),
  companyProfile: text("company_profile"),
  category: text("category"),
  projectType: text("project_type"),
  projectLaunchInfo: text("project_launch_info"),
  aboutProject: text("about_project"),
  projectVision: text("project_vision"),
  projectMission: text("project_mission"),
  problemBeingSolved: text("problem_being_solved"),
  projectSolution: text("project_solution"),
  mainFeatures: text("main_features"),
  productUtility: text("product_utility"),
  ecosystemInformation: text("ecosystem_information"),
  developmentStage: text("development_stage"),
  targetAudience: text("target_audience"),
  logoPath: text("logo_path"),
  bannerPath: text("banner_path"),
  projectImages: jsonb("project_images").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  projectDocuments: jsonb("project_documents").$type<ProjectDocument[]>().notNull().default(sql`'[]'::jsonb`),
  tokenLogoPath: text("token_logo_path"),
  tokenName: text("token_name").notNull(),
  tokenSymbol: text("token_symbol").notNull(),
  tokenDetails: text("token_details").notNull(),
  tokenTotalSupply: text("token_total_supply"),
  tokenUtility: text("token_utility"),
  tokenDistribution: text("token_distribution"),
  tokenLaunchInfo: text("token_launch_info"),
  tokenDeployed: boolean("token_deployed").notNull().default(false),
  tokenContractAddress: text("token_contract_address"),
  network: text("network").notNull(),
  smartContractDetails: text("smart_contract_details").notNull(),
  website: text("website"),
  documentationUrl: text("documentation_url"),
  socialLinks: jsonb("social_links").$type<ProjectSocialLink[]>().notNull().default(sql`'[]'::jsonb`),
  ownerRepresentativeName: text("owner_representative_name"),
  ownerContactEmail: text("owner_contact_email"),
  ownerTelegramHandle: text("owner_telegram_handle"),
  additionalInformation: text("additional_information"),
  isPubliclyVisible: boolean("is_publicly_visible").notNull().default(true),
  isFeatured: boolean("is_featured").notNull().default(false),
  isVerified: boolean("is_verified").notNull().default(false),
  adminLabels: jsonb("admin_labels").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  displayOrder: integer("display_order").notNull().default(0),
  isPinned: boolean("is_pinned").notNull().default(false),
  status: text("status").notNull().default("draft"),
  reviewStage: text("review_stage").notNull().default("submitted"),
  isEnabled: boolean("is_enabled").notNull().default(false),
  isLocked: boolean("is_locked").notNull().default(false),
  paymentExempt: boolean("payment_exempt").notNull().default(false),
  reviewReason: text("review_reason"),
  projectStatusOverride: text("project_status_override"),
  inactiveReason: text("inactive_reason"),
  publishedSnapshot: jsonb("published_snapshot").$type<ProjectPublicSnapshot | null>(),
  version: integer("version").notNull().default(1),
  approvedVersion: integer("approved_version").notNull().default(0),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  reviewedBy: text("reviewed_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("project_status_valid", sql`${table.status} IN ('draft', 'review_pending', 'changes_requested', 'approved', 'rejected')`),
  check("project_review_stage_valid", sql`${table.reviewStage} IN ('submitted', 'under_verification')`),
  check("project_status_override_valid", sql`${table.projectStatusOverride} IS NULL OR ${table.projectStatusOverride} IN ('upcoming', 'running', 'inactive', 'completed')`),
  check("project_inactive_reason_valid", sql`${table.projectStatusOverride} <> 'inactive' OR (${table.inactiveReason} IS NOT NULL AND char_length(trim(${table.inactiveReason})) > 0)`),
  check("project_versions_valid", sql`${table.version} > 0 AND ${table.approvedVersion} >= 0 AND ${table.approvedVersion} <= ${table.version}`),
  index("projects_owner_updated_idx").on(table.ownerUserId, table.updatedAt),
  index("projects_public_idx").on(table.isEnabled, table.isLocked, table.status),
  index("projects_discovery_order_idx").on(table.isPinned, table.displayOrder, table.createdAt),
  index("projects_not_deleted_idx").on(table.deletedAt),
]);

export const projectStatusHistory = pgTable("project_status_history", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "restrict" }),
  previousStatus: text("previous_status"),
  nextStatus: text("next_status").notNull(),
  reason: text("reason"),
  actorUserId: text("actor_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("project_status_history_next_valid", sql`${table.nextStatus} IN ('upcoming', 'running', 'inactive', 'completed', 'deleted')`),
  check("project_status_history_previous_valid", sql`${table.previousStatus} IS NULL OR ${table.previousStatus} IN ('upcoming', 'running', 'inactive', 'completed')`),
  index("project_status_history_project_created_idx").on(table.projectId, table.createdAt),
]);

export const projectRevisionHistory = pgTable("project_revision_history", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "restrict" }),
  actorUserId: text("actor_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  version: integer("version").notNull(),
  reason: text("reason"),
  beforeSnapshot: jsonb("before_snapshot").$type<Record<string, unknown>>().notNull(),
  afterSnapshot: jsonb("after_snapshot").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("project_revision_history_version_valid", sql`${table.version} > 0`),
  index("project_revision_history_project_created_idx").on(table.projectId, table.createdAt),
]);

export const projectCampaigns = pgTable("project_campaigns", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
  ownerUserId: text("owner_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "restrict" }),
  isOfficial: boolean("is_official").notNull().default(false),
  name: text("name").notNull(),
  description: text("description").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  timezone: text("timezone"),
  campaignInstructions: text("campaign_instructions"),
  eligibilityConditions: text("eligibility_conditions"),
  participationLimit: integer("participation_limit"),
  network: text("network").notNull(),
  airdropType: text("airdrop_type"),
  campaignContractAddress: text("campaign_contract_address"),
  tokenSymbol: text("token_symbol").notNull(),
  tasks: jsonb("tasks").$type<CampaignTaskConfig[]>().notNull().default(sql`'[]'::jsonb`),
  displayOrder: integer("display_order").notNull().default(0),
  isPinned: boolean("is_pinned").notNull().default(false),
  statusOverride: text("status_override"),
  calendarEnabled: boolean("calendar_enabled").notNull().default(true),
  calendarShortDescription: text("calendar_short_description"),
  calendarClaimStatus: text("calendar_claim_status").notNull().default("not_started"),
  calendarClaimUrl: text("calendar_claim_url"),
  adminLabels: jsonb("admin_labels").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  referralRewardAmount: numeric("referral_reward_amount", { precision: 78, scale: 18 }).notNull().default("0"),
  referralRewardDetails: text("referral_reward_details"),
  promotionTarget: integer("promotion_target"),
  tokenDistributionDetails: text("token_distribution_details").notNull(),
  gasPayer: text("gas_payer").notNull(),
  status: text("status").notNull().default("draft"),
  isEnabled: boolean("is_enabled").notNull().default(false),
  isLocked: boolean("is_locked").notNull().default(false),
  reviewReason: text("review_reason"),
  publishedSnapshot: jsonb("published_snapshot").$type<Record<string, unknown> | null>(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  reviewedBy: text("reviewed_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("project_campaign_status_valid", sql`${table.status} IN ('draft', 'review_pending', 'approved', 'rejected')`),
  check("project_campaign_gas_payer_valid", sql`${table.gasPayer} IN ('project_owner', 'user')`),
  check("project_campaign_airdrop_type_valid", sql`${table.airdropType} IS NULL OR ${table.airdropType} IN ('testnet', 'mainnet')`),
  check("project_campaign_status_override_valid", sql`${table.statusOverride} IS NULL OR ${table.statusOverride} IN ('inactive', 'complete')`),
  check("project_campaign_calendar_claim_status_valid", sql`${table.calendarClaimStatus} IN ('live', 'not_started', 'closed')`),
  check("project_campaign_calendar_summary_valid", sql`${table.calendarShortDescription} IS NULL OR char_length(${table.calendarShortDescription}) BETWEEN 1 AND 300`),
  check("project_campaign_calendar_claim_url_valid", sql`${table.calendarClaimUrl} IS NULL OR (char_length(${table.calendarClaimUrl}) <= 2048 AND ${table.calendarClaimUrl} LIKE 'https://%')`),
  check("project_campaign_referral_reward_nonnegative", sql`${table.referralRewardAmount} >= 0`),
  check("project_campaign_promotion_target_valid", sql`${table.promotionTarget} IS NULL OR ${table.promotionTarget} > 0`),
  check("project_campaign_participation_limit_valid", sql`${table.participationLimit} IS NULL OR ${table.participationLimit} > 0`),
  check("project_campaign_scope_valid", sql`(${table.isOfficial} = true AND ${table.projectId} IS NULL) OR (${table.isOfficial} = false AND ${table.projectId} IS NOT NULL)`),
  uniqueIndex("project_campaign_single_official_idx").on(table.isOfficial).where(sql`${table.isOfficial} = true`),
  index("project_campaigns_project_idx").on(table.projectId, table.createdAt),
  index("project_campaigns_owner_idx").on(table.ownerUserId, table.createdAt),
  index("project_campaigns_public_idx").on(table.isEnabled, table.isLocked, table.status, table.startsAt, table.endsAt),
  index("project_campaigns_display_order_idx").on(table.displayOrder, table.createdAt),
]);

export const insertProjectOwnerRequestSchema = createInsertSchema(projectOwnerRequests).omit({ id: true, createdAt: true });
export const insertProjectSchema = createInsertSchema(projects).omit({ id: true, createdAt: true, updatedAt: true });
export const insertProjectCampaignSchema = createInsertSchema(projectCampaigns).omit({ id: true, createdAt: true, updatedAt: true });

export type ProjectOwnerRequest = typeof projectOwnerRequests.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type ProjectCampaign = typeof projectCampaigns.$inferSelect;
export type InsertProjectOwnerRequest = z.infer<typeof insertProjectOwnerRequestSchema>;
export type InsertProject = z.infer<typeof insertProjectSchema>;
export type InsertProjectCampaign = z.infer<typeof insertProjectCampaignSchema>;
