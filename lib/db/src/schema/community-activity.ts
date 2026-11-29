import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { appUsers } from "./auth-user";
import { projectCampaigns } from "./project-desk";

export const communityActivityTypes = [
  "user_joined",
  "task_completed",
  "referral_reward_accrued",
  "claim_verified",
  "deposit_verified",
  "withdrawal_verified",
] as const;

export const communityActivities = pgTable("community_activities", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorUserId: text("actor_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  countryName: text("country_name"),
  eventType: text("event_type").notNull(),
  campaignId: uuid("campaign_id").references(() => projectCampaigns.id, { onDelete: "set null" }),
  campaignName: text("campaign_name"),
  tokenSymbol: text("token_symbol"),
  amount: numeric("amount", { precision: 78, scale: 18 }),
  popupStatus: text("popup_status").notNull().default("pending"),
  popupPublishedAt: timestamp("popup_published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("community_activity_type_valid", sql`${table.eventType} IN ('user_joined', 'task_completed', 'referral_reward_accrued', 'claim_verified', 'deposit_verified', 'withdrawal_verified')`),
  check("community_activity_popup_status_valid", sql`${table.popupStatus} IN ('pending', 'published', 'skipped')`),
  check("community_activity_amount_nonnegative", sql`${table.amount} IS NULL OR ${table.amount} >= 0`),
  index("community_activities_created_idx").on(table.createdAt),
  index("community_activities_popup_idx").on(table.popupStatus, table.createdAt),
  index("community_activities_popup_published_idx").on(table.popupPublishedAt),
]);

export const communityActivitySettings = pgTable("community_activity_settings", {
  id: text("id").primaryKey().default("primary"),
  publicEnabled: boolean("public_enabled").notNull().default(true),
  notificationsPerMinute: integer("notifications_per_minute").notNull().default(1),
  updatedBy: text("updated_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("community_activity_settings_singleton", sql`${table.id} = 'primary'`),
  check("community_activity_settings_rate_valid", sql`${table.notificationsPerMinute} BETWEEN 1 AND 3`),
]);
