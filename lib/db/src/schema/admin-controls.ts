import { sql } from "drizzle-orm";
import { check, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsers } from "./auth-user";

export type FooterSocialLink = { platform: string; url: string };

export const platformSettings = pgTable("platform_settings", {
  id: text("id").primaryKey().default("primary"),
  campaignSortMode: text("campaign_sort_mode").notNull().default("automatic"),
  updatedBy: text("updated_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("platform_settings_singleton", sql`${table.id} = 'primary'`),
  check("platform_settings_sort_mode_valid", sql`${table.campaignSortMode} IN ('automatic', 'manual')`),
]);

export const footerSettings = pgTable("footer_settings", {
  id: text("id").primaryKey().default("primary"),
  socialLinks: jsonb("social_links").$type<FooterSocialLink[]>().notNull().default(sql`'[]'::jsonb`),
  telegramSupportUrl: text("telegram_support_url"),
  supportEmail: text("support_email"),
  footerText: text("footer_text").notNull().default("Airdrop Launchpad · Campaigns are reviewed before appearing in discovery."),
  updatedBy: text("updated_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("footer_settings_singleton", sql`${table.id} = 'primary'`),
]);

export const insertPlatformSettingsSchema = createInsertSchema(platformSettings).omit({ updatedAt: true });
export const insertFooterSettingsSchema = createInsertSchema(footerSettings).omit({ updatedAt: true });

export type PlatformSettings = typeof platformSettings.$inferSelect;
export type FooterSettings = typeof footerSettings.$inferSelect;
export type InsertPlatformSettings = z.infer<typeof insertPlatformSettingsSchema>;
export type InsertFooterSettings = z.infer<typeof insertFooterSettingsSchema>;
