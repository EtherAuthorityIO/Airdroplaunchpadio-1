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
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsers } from "./auth-user";

export const runningNewsItems = pgTable("running_news_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  url: text("url"),
  isActive: boolean("is_active").notNull().default(true),
  displayOrder: integer("display_order").notNull().default(0),
  createdBy: text("created_by").notNull().references(() => appUsers.clerkUserId, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("running_news_title_not_blank", sql`length(trim(${table.title})) > 0`),
  check("running_news_title_length_valid", sql`length(${table.title}) <= 180`),
  check("running_news_display_order_nonnegative", sql`${table.displayOrder} >= 0`),
  check("running_news_url_length_valid", sql`${table.url} IS NULL OR (length(trim(${table.url})) > 0 AND length(${table.url}) <= 2048)`),
  index("running_news_active_order_idx").on(table.isActive, table.displayOrder, table.createdAt),
]);

export const insertRunningNewsItemSchema = createInsertSchema(runningNewsItems)
  .omit({ id: true, createdAt: true, updatedAt: true });

export type RunningNewsItem = typeof runningNewsItems.$inferSelect;
export type InsertRunningNewsItem = z.infer<typeof insertRunningNewsItemSchema>;
