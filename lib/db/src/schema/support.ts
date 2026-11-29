import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsers } from "./auth-user";
import { projectCampaigns, projects } from "./project-desk";

export const supportCategories = ["airdrop", "referral", "project", "other"] as const;
export const supportThreadStatuses = ["open", "resolved"] as const;

export const supportThreads = pgTable("support_threads", {
  id: uuid("id").primaryKey().defaultRandom(),
  createdBy: text("created_by").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  category: text("category").notNull(),
  subject: text("subject").notNull(),
  projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
  campaignId: uuid("campaign_id").references(() => projectCampaigns.id, { onDelete: "set null" }),
  status: text("status").notNull().default("open"),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("support_thread_category_valid", sql`${table.category} IN ('airdrop', 'referral', 'project', 'other')`),
  check("support_thread_status_valid", sql`${table.status} IN ('open', 'resolved')`),
  index("support_threads_owner_last_message_idx").on(table.createdBy, table.lastMessageAt),
  index("support_threads_queue_idx").on(table.status, table.lastMessageAt),
]);

export const supportMessages = pgTable("support_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  threadId: uuid("thread_id").notNull().references(() => supportThreads.id, { onDelete: "cascade" }),
  senderUserId: text("sender_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "restrict" }),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("support_messages_thread_created_idx").on(table.threadId, table.createdAt),
]);

export const insertSupportThreadSchema = createInsertSchema(supportThreads).omit({ id: true, createdAt: true, updatedAt: true });
export const insertSupportMessageSchema = createInsertSchema(supportMessages).omit({ id: true, createdAt: true });

export type SupportThread = typeof supportThreads.$inferSelect;
export type SupportMessage = typeof supportMessages.$inferSelect;
export type InsertSupportThread = z.infer<typeof insertSupportThreadSchema>;
export type InsertSupportMessage = z.infer<typeof insertSupportMessageSchema>;
