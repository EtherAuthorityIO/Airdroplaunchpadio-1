import { sql } from "drizzle-orm";
import {
  boolean, check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsers } from "./auth-user";
import { publicFaqs } from "./official-content";

export const safetyReportCategories = [
  "fake_launchpad_account",
  "suspicious_project_listing",
  "fake_claim_link",
  "fraudulent_social_account",
  "phishing_website",
  "suspicious_platform_content",
  "other",
] as const;
export const safetyReportStatuses = ["submitted", "under_review", "resolved", "rejected"] as const;
export const safetyWarningSeverities = ["critical", "warning", "info"] as const;
export const safetyGuideRevisionStatuses = ["draft", "published", "archived"] as const;

export const safetyGuideRevisions = pgTable("safety_guide_revisions", {
  id: uuid("id").primaryKey().defaultRandom(),
  seedKey: text("seed_key"),
  title: text("title").notNull(),
  metaDescription: text("meta_description").notNull(),
  status: text("status", { enum: safetyGuideRevisionStatuses }).notNull(),
  version: integer("version").notNull().default(1),
  createdBy: text("created_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("safety_guide_revision_title_valid", sql`length(btrim(${table.title})) BETWEEN 1 AND 180`),
  check("safety_guide_revision_description_valid", sql`length(btrim(${table.metaDescription})) BETWEEN 1 AND 320`),
  check("safety_guide_revision_status_valid", sql`${table.status} IN ('draft', 'published', 'archived')`),
  check("safety_guide_revision_version_valid", sql`${table.version} >= 1`),
  uniqueIndex("safety_guide_revision_seed_key_unique").on(table.seedKey),
  index("safety_guide_revision_status_idx").on(table.status, table.updatedAt),
]);

export const safetyGuideState = pgTable("safety_guide_state", {
  id: text("id").primaryKey().default("primary"),
  draftRevisionId: uuid("draft_revision_id").references(() => safetyGuideRevisions.id, { onDelete: "set null" }),
  publishedRevisionId: uuid("published_revision_id").references(() => safetyGuideRevisions.id, { onDelete: "set null" }),
  version: integer("version").notNull().default(1),
  updatedBy: text("updated_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("safety_guide_state_singleton", sql`${table.id} = 'primary'`),
  check("safety_guide_state_version_valid", sql`${table.version} >= 1`),
]);

export const safetyGuideSections = pgTable("safety_guide_sections", {
  id: uuid("id").primaryKey().defaultRandom(),
  revisionId: uuid("revision_id").notNull().references(() => safetyGuideRevisions.id, { onDelete: "cascade" }),
  seedKey: text("seed_key"),
  heading: text("heading").notNull(),
  body: text("body").notNull(),
  iconKey: text("icon_key"),
  iconPath: text("icon_path"),
  imagePath: text("image_path"),
  imageAlt: text("image_alt"),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("safety_guide_section_heading_valid", sql`length(btrim(${table.heading})) BETWEEN 1 AND 180`),
  check("safety_guide_section_body_valid", sql`length(btrim(${table.body})) BETWEEN 1 AND 24000`),
  check("safety_guide_section_order_valid", sql`${table.sortOrder} >= 0`),
  check("safety_guide_section_version_valid", sql`${table.version} >= 1`),
  check("safety_guide_section_icon_choice_valid", sql`${table.iconKey} IS NULL OR ${table.iconPath} IS NULL`),
  uniqueIndex("safety_guide_section_seed_unique").on(table.revisionId, table.seedKey),
  index("safety_guide_sections_order_idx").on(table.revisionId, table.active, table.sortOrder),
]);

export const safetyGuideWarnings = pgTable("safety_guide_warnings", {
  id: uuid("id").primaryKey().defaultRandom(),
  revisionId: uuid("revision_id").notNull().references(() => safetyGuideRevisions.id, { onDelete: "cascade" }),
  seedKey: text("seed_key"),
  title: text("title").notNull(),
  body: text("body").notNull(),
  severity: text("severity", { enum: safetyWarningSeverities }).notNull().default("warning"),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("safety_guide_warning_title_valid", sql`length(btrim(${table.title})) BETWEEN 1 AND 180`),
  check("safety_guide_warning_body_valid", sql`length(btrim(${table.body})) BETWEEN 1 AND 3000`),
  check("safety_guide_warning_severity_valid", sql`${table.severity} IN ('critical', 'warning', 'info')`),
  check("safety_guide_warning_order_valid", sql`${table.sortOrder} >= 0`),
  check("safety_guide_warning_version_valid", sql`${table.version} >= 1`),
  uniqueIndex("safety_guide_warning_seed_unique").on(table.revisionId, table.seedKey),
  index("safety_guide_warnings_order_idx").on(table.revisionId, table.active, table.sortOrder),
]);

export const safetyGuideFaqs = pgTable("safety_guide_faqs", {
  id: uuid("id").primaryKey().defaultRandom(),
  revisionId: uuid("revision_id").notNull().references(() => safetyGuideRevisions.id, { onDelete: "cascade" }),
  faqId: uuid("faq_id").notNull().references(() => publicFaqs.id, { onDelete: "cascade" }),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("safety_guide_faq_order_valid", sql`${table.sortOrder} >= 0`),
  uniqueIndex("safety_guide_faq_revision_faq_unique").on(table.revisionId, table.faqId),
  index("safety_guide_faq_order_idx").on(table.revisionId, table.sortOrder),
]);

export const safetyReports = pgTable("safety_reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  reference: text("reference").notNull(),
  reporterUserId: text("reporter_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  category: text("category", { enum: safetyReportCategories }).notNull(),
  name: text("name").notNull(),
  suspiciousUrl: text("suspicious_url"),
  description: text("description").notNull(),
  status: text("status", { enum: safetyReportStatuses }).notNull().default("submitted"),
  submissionKey: uuid("submission_key").notNull(),
  fingerprint: text("fingerprint").notNull(),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("safety_report_reference_valid", sql`length(btrim(${table.reference})) BETWEEN 8 AND 40`),
  check("safety_report_category_valid", sql`${table.category} IN ('fake_launchpad_account', 'suspicious_project_listing', 'fake_claim_link', 'fraudulent_social_account', 'phishing_website', 'suspicious_platform_content', 'other')`),
  check("safety_report_name_valid", sql`length(btrim(${table.name})) BETWEEN 1 AND 160`),
  check("safety_report_url_length_valid", sql`${table.suspiciousUrl} IS NULL OR length(${table.suspiciousUrl}) <= 2048`),
  check("safety_report_description_valid", sql`length(btrim(${table.description})) BETWEEN 1 AND 8000`),
  check("safety_report_status_valid", sql`${table.status} IN ('submitted', 'under_review', 'resolved', 'rejected')`),
  check("safety_report_version_valid", sql`${table.version} >= 1`),
  uniqueIndex("safety_report_reference_unique").on(table.reference),
  uniqueIndex("safety_report_user_submission_unique").on(table.reporterUserId, table.submissionKey),
  index("safety_report_queue_idx").on(table.status, table.createdAt),
  index("safety_report_user_fingerprint_idx").on(table.reporterUserId, table.fingerprint, table.createdAt),
]);

export const safetyReportUploads = pgTable("safety_report_uploads", {
  id: uuid("id").primaryKey().defaultRandom(),
  reporterUserId: text("reporter_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  objectPath: text("object_path").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  reportId: uuid("report_id").references(() => safetyReports.id, { onDelete: "cascade" }),
  finalObjectPath: text("final_object_path"),
  finalContentType: text("final_content_type"),
  finalSize: integer("final_size"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  attachedAt: timestamp("attached_at", { withTimezone: true }),
}, (table) => [
  check("safety_report_upload_content_type_valid", sql`${table.contentType} IN ('image/png', 'image/jpeg', 'image/webp')`),
  check("safety_report_upload_size_valid", sql`${table.size} BETWEEN 1 AND 5242880`),
  check("safety_report_upload_final_size_valid", sql`${table.finalSize} IS NULL OR ${table.finalSize} BETWEEN 1 AND 5242880`),
  uniqueIndex("safety_report_upload_object_unique").on(table.objectPath),
  uniqueIndex("safety_report_upload_report_unique").on(table.reportId),
  index("safety_report_upload_owner_idx").on(table.reporterUserId, table.createdAt),
]);

export const safetyReportNotes = pgTable("safety_report_notes", {
  id: uuid("id").primaryKey().defaultRandom(),
  reportId: uuid("report_id").notNull().references(() => safetyReports.id, { onDelete: "cascade" }),
  authorUserId: text("author_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "restrict" }),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("safety_report_note_body_valid", sql`length(btrim(${table.body})) BETWEEN 1 AND 4000`),
  index("safety_report_notes_report_created_idx").on(table.reportId, table.createdAt),
]);

/** Retained as an audit trail even after a report is deleted. */
export const safetyReportEvents = pgTable("safety_report_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  reportId: uuid("report_id").notNull(),
  actorUserId: text("actor_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  action: text("action").notNull(),
  fromStatus: text("from_status"),
  toStatus: text("to_status"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("safety_report_event_action_valid", sql`${table.action} IN ('submitted', 'status_changed', 'internal_note_added', 'deleted')`),
  index("safety_report_events_report_created_idx").on(table.reportId, table.createdAt),
]);

export const insertSafetyGuideRevisionSchema = createInsertSchema(safetyGuideRevisions).omit({ id: true, createdAt: true, updatedAt: true });
export const insertSafetyGuideSectionSchema = createInsertSchema(safetyGuideSections).omit({ id: true, createdAt: true, updatedAt: true });
export const insertSafetyGuideWarningSchema = createInsertSchema(safetyGuideWarnings).omit({ id: true, createdAt: true, updatedAt: true });
export const insertSafetyReportSchema = createInsertSchema(safetyReports).omit({ id: true, createdAt: true, updatedAt: true });
export type SafetyGuideRevision = typeof safetyGuideRevisions.$inferSelect;
export type SafetyGuideState = typeof safetyGuideState.$inferSelect;
export type SafetyGuideSection = typeof safetyGuideSections.$inferSelect;
export type SafetyGuideWarning = typeof safetyGuideWarnings.$inferSelect;
export type SafetyGuideFaq = typeof safetyGuideFaqs.$inferSelect;
export type SafetyReport = typeof safetyReports.$inferSelect;
export type SafetyReportUpload = typeof safetyReportUploads.$inferSelect;
export type SafetyReportNote = typeof safetyReportNotes.$inferSelect;
export type SafetyReportEvent = typeof safetyReportEvents.$inferSelect;
export type InsertSafetyGuideRevision = z.infer<typeof insertSafetyGuideRevisionSchema>;
export type InsertSafetyGuideSection = z.infer<typeof insertSafetyGuideSectionSchema>;
export type InsertSafetyGuideWarning = z.infer<typeof insertSafetyGuideWarningSchema>;
export type InsertSafetyReport = z.infer<typeof insertSafetyReportSchema>;
