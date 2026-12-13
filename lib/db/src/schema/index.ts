export * from "./blog";
export * from "./browser-push";
// Export your models here. Add one export per file
// export * from "./posts";
//
// Each model/table should ideally be split into different files.
// Each model/table should define a Drizzle table, insert schema, and types:
//
//   import { pgTable, text, serial } from "drizzle-orm/pg-core";
//   import { createInsertSchema } from "drizzle-zod";
//   import { z } from "zod/v4";
//
//   export const postsTable = pgTable("posts", {
//     id: serial("id").primaryKey(),
//     title: text("title").notNull(),
//   });
//
//   export const insertPostSchema = createInsertSchema(postsTable).omit({ id: true });
//   export type InsertPost = z.infer<typeof insertPostSchema>;
//   export type Post = typeof postsTable.$inferSelect;

export * from "./foundation";
export * from "./auth-user";
export * from "./auth-identities";
export * from "./communications";
export * from "./dashboard-announcements";
export * from "./running-news";
export * from "./project-desk";
export * from "./project-payments";
export * from "./campaign-task-progress";
export * from "./campaign-claims";
export * from "./wallets";
export * from "./referrals";
export * from "./official-campaign";
export * from "./official-information";
export * from "./campaign-funding-monitor";
export * from "./community-activity";
export * from "./admin-controls";
export * from "./support";
export * from "./discovery";
export * from "./platform-analytics";
export * from "./official-content";
export * from "./safety";
export * from "./newsletter";
export * from "./telegram-onboarding";
export * from "./community-voting";