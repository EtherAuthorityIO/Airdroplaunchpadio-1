import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { appUsers } from "./auth-user";

/** Admin-managed public information for the permanent Airdrop Launchpad campaign. */
export const officialInformation = pgTable("official_information", {
  id: text("id").primaryKey().default("primary"),
  roadmapTitle: text("roadmap_title").notNull().default(""),
  roadmapFileName: text("roadmap_file_name"),
  roadmapObjectPath: text("roadmap_object_path"),
  roadmapIsActive: boolean("roadmap_is_active").notNull().default(false),
  tokenDetailsHtml: text("token_details_html").notNull().default(""),
  tokenDetailsIsActive: boolean("token_details_is_active").notNull().default(false),
  airdropDetailsHtml: text("airdrop_details_html").notNull().default(""),
  airdropDetailsIsActive: boolean("airdrop_details_is_active").notNull().default(false),
  version: integer("version").notNull().default(1),
  updatedBy: text("updated_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("official_information_singleton", sql`${table.id} = 'primary'`),
  check("official_information_version_positive", sql`${table.version} > 0`),
  check(
    "official_information_roadmap_complete",
    sql`(${table.roadmapObjectPath} IS NULL AND ${table.roadmapFileName} IS NULL AND ${table.roadmapIsActive} = false)
      OR (${table.roadmapObjectPath} IS NOT NULL AND ${table.roadmapFileName} IS NOT NULL)`,
  ),
]);

/** Short-lived, Admin-owned sessions for direct PDF uploads to private App Storage. */
export const officialInformationUploads = pgTable("official_information_uploads", {
  id: uuid("id").primaryKey().defaultRandom(),
  objectPath: text("object_path").notNull().unique(),
  fileName: text("file_name").notNull(),
  expectedSize: integer("expected_size").notNull(),
  createdBy: text("created_by").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  status: text("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (table) => [
  check("official_information_upload_size", sql`${table.expectedSize} > 0 AND ${table.expectedSize} <= 20971520`),
  check("official_information_upload_status", sql`${table.status} IN ('pending', 'cleanup')`),
  index("official_information_upload_expiry_idx").on(table.status, table.expiresAt),
  index("official_information_upload_admin_idx").on(table.createdBy, table.createdAt),
]);

export type OfficialInformation = typeof officialInformation.$inferSelect;
export type OfficialInformationUpload = typeof officialInformationUploads.$inferSelect;
