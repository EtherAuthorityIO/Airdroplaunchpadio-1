import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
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
  "project_viewed",
  "blog_viewed",
] as const;
export type CommunityActivityType = typeof communityActivityTypes[number];

export const communityActivities = pgTable("community_activities", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorUserId: text("actor_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  countryName: text("country_name"),
  countryCode: text("country_code"),
  eventType: text("event_type").notNull(),
  campaignId: uuid("campaign_id").references(() => projectCampaigns.id, { onDelete: "set null" }),
  campaignName: text("campaign_name"),
  tokenSymbol: text("token_symbol"),
  amount: numeric("amount", { precision: 78, scale: 18 }),
  popupStatus: text("popup_status").notNull().default("pending"),
  popupPublishedAt: timestamp("popup_published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("community_activity_type_valid", sql`${table.eventType} IN ('user_joined', 'task_completed', 'referral_reward_accrued', 'claim_verified', 'deposit_verified', 'withdrawal_verified', 'project_viewed', 'blog_viewed')`),
  check("community_activity_country_code_valid", sql`${table.countryCode} IS NULL OR ${table.countryCode} ~ '^[A-Z]{2}$'`),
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
  enabledEventTypes: jsonb("enabled_event_types").$type<CommunityActivityType[]>().notNull()
    .default(sql`'["user_joined","task_completed","referral_reward_accrued","claim_verified","deposit_verified","withdrawal_verified","project_viewed","blog_viewed"]'::jsonb`),
  minimumIntervalSeconds: integer("minimum_interval_seconds").notNull().default(1),
  popupDurationSeconds: integer("popup_duration_seconds").notNull().default(5),
  maxSimultaneousPopups: integer("max_simultaneous_popups").notNull().default(1),
  updatedBy: text("updated_by").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("community_activity_settings_singleton", sql`${table.id} = 'primary'`),
  check("community_activity_settings_rate_valid", sql`${table.notificationsPerMinute} BETWEEN 1 AND 3`),
  check("community_activity_settings_types_array", sql`jsonb_typeof(${table.enabledEventTypes}) = 'array'`),
  check("community_activity_settings_interval_valid", sql`${table.minimumIntervalSeconds} BETWEEN 1 AND 60`),
  check("community_activity_settings_duration_valid", sql`${table.popupDurationSeconds} BETWEEN 5 AND 6`),
  check("community_activity_settings_simultaneous_valid", sql`${table.maxSimultaneousPopups} BETWEEN 1 AND 3`),
]);
