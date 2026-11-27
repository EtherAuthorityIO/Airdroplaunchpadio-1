import { check, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/** Operational installation identity, not a campaign or financial business record. */
export const foundationInstallation = pgTable("foundation_installation", {
  id: text("id").primaryKey(),
  schemaVersion: integer("schema_version").notNull(),
  environment: text("environment").notNull(),
  installedAt: timestamp("installed_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check("foundation_singleton", sql`${table.id} = 'primary'`),
  check("foundation_schema_positive", sql`${table.schemaVersion} > 0`),
  check("foundation_environment", sql`${table.environment} IN ('development', 'staging', 'production')`),
]);

export const insertFoundationInstallationSchema = createInsertSchema(foundationInstallation).omit({ installedAt: true });
export type InsertFoundationInstallation = z.infer<typeof insertFoundationInstallationSchema>;
export type FoundationInstallation = typeof foundationInstallation.$inferSelect;
