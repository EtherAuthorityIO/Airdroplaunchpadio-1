import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { appUsers } from "./auth-user";

/**
 * Verified Clerk identities linked to a canonical application user.
 * Alias identities never replace the app user's primary ID or its related records.
 */
export const appAuthIdentities = pgTable("app_auth_identities", {
  clerkUserId: text("clerk_user_id").primaryKey(),
  appUserId: text("app_user_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "cascade" }),
  linkedAt: timestamp("linked_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("app_auth_identities_app_user_idx").on(table.appUserId),
]);
