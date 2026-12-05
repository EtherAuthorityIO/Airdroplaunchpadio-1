import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { appUsers } from "./auth-user";

export const dashboardAnnouncements = pgTable("dashboard_announcements", {
  id: uuid("id").primaryKey().defaultRandom(),
  createdBy: text("created_by").notNull().references(() => appUsers.clerkUserId, { onDelete: "restrict" }),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  status: text("status").notNull().default("draft"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  check("dashboard_announcement_status_valid", sql`${table.status} IN ('draft', 'published')`),
  check("dashboard_announcement_subject_not_blank", sql`length(trim(${table.subject})) > 0`),
  check("dashboard_announcement_body_not_blank", sql`length(trim(${table.body})) > 0`),
  index("dashboard_announcements_status_created_idx").on(table.status, table.createdAt),
]);

export const insertDashboardAnnouncementSchema = createInsertSchema(dashboardAnnouncements)
  .omit({ id: true, createdAt: true, updatedAt: true, publishedAt: true });

export type DashboardAnnouncement = typeof dashboardAnnouncements.$inferSelect;
export type InsertDashboardAnnouncement = z.infer<typeof insertDashboardAnnouncementSchema>;
