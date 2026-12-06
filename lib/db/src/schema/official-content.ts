import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsers } from "./auth-user";

export const officialSocialAccounts = pgTable("official_social_accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  platform: text("platform").notNull(),
  accountName: text("account_name").notNull(),
  url: text("url").notNull(),
  iconKey: text("icon_key"),
  iconPath: text("icon_path"),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  version: integer("version").notNull().default(1),
  updatedBy: text("updated_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("official_social_platform_valid", sql`length(btrim(${table.platform})) BETWEEN 1 AND 60`),
  check("official_social_name_valid", sql`length(btrim(${table.accountName})) BETWEEN 1 AND 120`),
  check("official_social_url_length_valid", sql`length(${table.url}) BETWEEN 1 AND 2048`),
  check("official_social_icon_choice_valid", sql`(${table.iconKey} IS NOT NULL AND ${table.iconPath} IS NULL) OR (${table.iconKey} IS NULL AND ${table.iconPath} IS NOT NULL)`),
  check("official_social_order_valid", sql`${table.sortOrder} >= 0`),
  check("official_social_version_valid", sql`${table.version} >= 1`),
  index("official_social_accounts_order_idx").on(table.active, table.sortOrder, table.createdAt),
]);

export const publicFaqs = pgTable("public_faqs", {
  id: uuid("id").primaryKey().defaultRandom(),
  seedKey: text("seed_key"),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  category: text("category").notNull().default("General"),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  version: integer("version").notNull().default(1),
  updatedBy: text("updated_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("public_faq_question_valid", sql`length(btrim(${table.question})) BETWEEN 1 AND 300`),
  check("public_faq_answer_valid", sql`length(btrim(${table.answer})) BETWEEN 1 AND 6000`),
  check("public_faq_category_valid", sql`length(btrim(${table.category})) BETWEEN 1 AND 80`),
  check("public_faq_order_valid", sql`${table.sortOrder} >= 0`),
  check("public_faq_version_valid", sql`${table.version} >= 1`),
  uniqueIndex("public_faq_seed_key_unique").on(table.seedKey),
  index("public_faq_public_order_idx").on(table.active, table.sortOrder, table.createdAt),
]);

export const insertOfficialSocialAccountSchema = createInsertSchema(officialSocialAccounts).omit({ id: true, createdAt: true, updatedAt: true });
export const insertPublicFaqSchema = createInsertSchema(publicFaqs).omit({ id: true, createdAt: true, updatedAt: true });
export type OfficialSocialAccount = typeof officialSocialAccounts.$inferSelect;
export type PublicFaq = typeof publicFaqs.$inferSelect;
export type InsertOfficialSocialAccount = z.infer<typeof insertOfficialSocialAccountSchema>;
export type InsertPublicFaq = z.infer<typeof insertPublicFaqSchema>;
