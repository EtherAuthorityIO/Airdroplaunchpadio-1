import { sql } from "drizzle-orm";
import { check, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsers } from "./auth-user";
import type { ProjectDocumentRole } from "./project-desk";

export type FooterSocialLink = { platform: string; url: string };
export type DiscoverySectionSetting = {
  key: string;
  title: string;
  enabled: boolean;
  displayOrder: number;
  projectLimit: number;
  sort: string;
};
export type DiscoveryLabelSetting = {
  key: string;
  title: string;
  enabled: boolean;
  assignment: "automatic" | "manual";
};
export type DiscoveryRankingWeights = {
  participants: number;
  likes: number;
  uniqueVisitors: number;
  completedTasks: number;
  recentActivity: number;
  popularity: number;
  verifiedStatus: number;
};
export type AdditionalNetworkSetting = {
  id: string;
  name: string;
  family: "evm" | "solana" | "tron" | "hyperliquid" | "bitcoin_utxo" | "stellar" | "near";
  chainId: string | null;
  addressFormat: "evm_hex" | "solana_base58" | "tron_base58" | "network_specific" | "bitcoin_script" | "stellar_strkey" | "near_account";
  integrationStatus: "configuration_required";
};

export const platformSettings = pgTable("platform_settings", {
  id: text("id").primaryKey().default("primary"),
  campaignSortMode: text("campaign_sort_mode").notNull().default("automatic"),
  projectRankingMode: text("project_ranking_mode").notNull().default("automatic"),
  discoveryCategories: jsonb("discovery_categories").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  discoverySections: jsonb("discovery_sections").$type<DiscoverySectionSetting[]>().notNull().default(sql`'[]'::jsonb`),
  discoveryLabels: jsonb("discovery_labels").$type<DiscoveryLabelSetting[]>().notNull().default(sql`'[]'::jsonb`),
  additionalNetworks: jsonb("additional_networks").$type<AdditionalNetworkSetting[]>().notNull().default(sql`'[]'::jsonb`),
  projectDocumentMaxBytes: integer("project_document_max_bytes").notNull().default(20971520),
  projectRequiredDocuments: jsonb("project_required_documents").$type<ProjectDocumentRole[]>().notNull().default(sql`'["whitepaper"]'::jsonb`),
  rankingWeights: jsonb("ranking_weights").$type<DiscoveryRankingWeights>().notNull().default(sql`'{"participants":20,"likes":15,"uniqueVisitors":15,"completedTasks":15,"recentActivity":15,"popularity":10,"verifiedStatus":10}'::jsonb`),
  updatedBy: text("updated_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("platform_settings_singleton", sql`${table.id} = 'primary'`),
  check("platform_settings_sort_mode_valid", sql`${table.campaignSortMode} IN ('automatic', 'manual')`),
  check("platform_settings_project_ranking_mode_valid", sql`${table.projectRankingMode} IN ('automatic', 'manual', 'hybrid')`),
  check("platform_settings_project_document_size_valid", sql`${table.projectDocumentMaxBytes} BETWEEN 1048576 AND 104857600`),
]);

export const footerSettings = pgTable("footer_settings", {
  id: text("id").primaryKey().default("primary"),
  socialLinks: jsonb("social_links").$type<FooterSocialLink[]>().notNull().default(sql`'[]'::jsonb`),
  telegramSupportUrl: text("telegram_support_url"),
  telegramChannelUrl: text("telegram_channel_url"),
  telegramGroupUrl: text("telegram_group_url"),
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
