import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { appUsers } from "./auth-user";
import { projects } from "./project-desk";

export const projectLikes = pgTable("project_likes", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("project_likes_project_user_idx").on(table.projectId, table.userId),
  index("project_likes_created_idx").on(table.createdAt),
]);

export const projectViews = pgTable("project_views", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("project_views_project_user_idx").on(table.projectId, table.userId),
  index("project_views_created_idx").on(table.createdAt),
]);

export type DiscoveryProjectOrderRecord = {
  projectId: string;
  isPinned: boolean;
  displayOrder: number;
};

export const discoveryRankingHistory = pgTable("discovery_ranking_history", {
  id: uuid("id").primaryKey().defaultRandom(),
  mode: text("mode").notNull(),
  projectCount: integer("project_count").notNull(),
  orderSnapshot: jsonb("order_snapshot").$type<DiscoveryProjectOrderRecord[]>().notNull(),
  weightsSnapshot: jsonb("weights_snapshot").$type<Record<string, number>>().notNull(),
  actorUserId: text("actor_user_id").references(() => appUsers.clerkUserId, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("discovery_ranking_history_mode_valid", sql`${table.mode} IN ('manual', 'automatic', 'hybrid')`),
  check("discovery_ranking_history_project_count_nonnegative", sql`${table.projectCount} >= 0`),
  index("discovery_ranking_history_created_idx").on(table.createdAt),
]);

