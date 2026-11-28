import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import type { ProjectSocialLink } from "./project-desk";
import { appUsers } from "./auth-user";
import { projectCampaigns } from "./project-desk";

export const officialCampaignSettings = pgTable("official_campaign_settings", {
  id: text("id").primaryKey().default("primary"),
  campaignId: uuid("campaign_id").references(() => projectCampaigns.id, { onDelete: "set null" }),
  website: text("website").notNull().default(""),
  socialLinks: jsonb("social_links").$type<ProjectSocialLink[]>().notNull().default(sql`'[]'::jsonb`),
  updatedBy: text("updated_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  uniqueIndex("official_campaign_settings_campaign_idx").on(table.campaignId).where(sql`${table.campaignId} IS NOT NULL`),
]);

export const officialCampaignAnnouncements = pgTable("official_campaign_announcements", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  isPublished: boolean("is_published").notNull().default(true),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdBy: text("created_by").notNull().references(() => appUsers.clerkUserId, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  index("official_campaign_announcements_published_idx").on(table.isPublished, table.publishedAt),
  index("official_campaign_announcements_created_idx").on(table.createdAt),
]);

export const insertOfficialCampaignSettingsSchema = createInsertSchema(officialCampaignSettings)
  .omit({ createdAt: true, updatedAt: true });
export const insertOfficialCampaignAnnouncementSchema = createInsertSchema(officialCampaignAnnouncements)
  .omit({ id: true, createdAt: true, updatedAt: true });

export type OfficialCampaignSettings = typeof officialCampaignSettings.$inferSelect;
export type OfficialCampaignAnnouncement = typeof officialCampaignAnnouncements.$inferSelect;
export type InsertOfficialCampaignSettings = z.infer<typeof insertOfficialCampaignSettingsSchema>;
export type InsertOfficialCampaignAnnouncement = z.infer<typeof insertOfficialCampaignAnnouncementSchema>;
