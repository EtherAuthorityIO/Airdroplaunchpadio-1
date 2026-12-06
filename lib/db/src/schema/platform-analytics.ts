import { sql } from "drizzle-orm";
import { boolean, date, index, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { appUsers } from "./auth-user";

export const analyticsSettings = pgTable("analytics_settings", {
  id: text("id").primaryKey().default("primary"),
  enabled: boolean("enabled").notNull().default(true),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const analyticsVisitors = pgTable("analytics_visitors", {
  id: uuid("id").primaryKey().defaultRandom(),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("analytics_visitors_first_seen_idx").on(t.firstSeenAt)]);
export const analyticsTrackingPauses = pgTable("analytics_tracking_pauses", {
  id: uuid("id").primaryKey().defaultRandom(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp("ended_at", { withTimezone: true }),
}, (t) => [index("analytics_tracking_pauses_started_idx").on(t.startedAt)]);
export const analyticsVisitorDays = pgTable("analytics_visitor_days", {
  visitorId: uuid("visitor_id").notNull().references(() => analyticsVisitors.id, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull().default(sql`(now() AT TIME ZONE 'UTC')::date`),
}, (t) => [primaryKey({ columns: [t.day, t.visitorId] })]);
export const analyticsUserDays = pgTable("analytics_user_days", {
  userId: text("user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull().default(sql`(now() AT TIME ZONE 'UTC')::date`),
}, (t) => [primaryKey({ columns: [t.day, t.userId] })]);
export const insertAnalyticsVisitorSchema = createInsertSchema(analyticsVisitors);
export const insertAnalyticsVisitorDaySchema = createInsertSchema(analyticsVisitorDays);
export const insertAnalyticsUserDaySchema = createInsertSchema(analyticsUserDays);
export type AnalyticsVisitor = typeof analyticsVisitors.$inferSelect;
