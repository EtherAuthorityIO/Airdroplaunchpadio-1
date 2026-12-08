import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { appUsers } from "./auth-user";
import { projectCampaigns } from "./project-desk";

export const campaignTaskCompletions = pgTable("campaign_task_completions", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id").notNull().references(() => projectCampaigns.id, { onDelete: "cascade" }),
  userClerkId: text("user_clerk_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  taskId: uuid("task_id").notNull(),
  verificationStatus: text("verification_status").notNull().default("unverified"),
  completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("campaign_task_completion_verification_status_valid", sql`${table.verificationStatus} IN ('unverified', 'verified')`),
  uniqueIndex("campaign_task_completions_user_campaign_task_unique").on(
    table.userClerkId,
    table.campaignId,
    table.taskId,
  ),
  index("campaign_task_completions_campaign_idx").on(table.campaignId, table.completedAt),
  index("campaign_task_completions_completed_idx").on(table.completedAt),
]);

export type CampaignTaskCompletion = typeof campaignTaskCompletions.$inferSelect;
