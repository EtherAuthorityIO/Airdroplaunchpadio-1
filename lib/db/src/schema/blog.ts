import { sql } from "drizzle-orm";
import { pgTable, text, timestamp, uuid, boolean, integer, jsonb, index, uniqueIndex, primaryKey, check, type AnyPgColumn } from "drizzle-orm/pg-core";
import { appUsers } from "./auth-user";

export const blogCategories = pgTable("blog_categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
}, t => [uniqueIndex("blog_category_name_unique").on(sql`lower(${t.name})`)]);

export interface BlogBannerConfig {
  title: string; subtitle: string; align: "left" | "center" | "right";
  position: "top" | "center" | "bottom"; imagePosition: "top" | "center" | "bottom" | "left" | "right";
  textColor: string; overlayColor: string; overlayOpacity: number;
}
export interface BlogSeoConfig {
  title: string; description: string; keywords: string; canonicalUrl: string | null;
  ogTitle: string; ogDescription: string;
}
export const blogPosts = pgTable("blog_posts", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  slug: text("slug").notNull(),
  excerpt: text("excerpt").notNull().default(""),
  authorId: text("author_id").notNull().references(() => appUsers.clerkUserId, { onDelete: "restrict" }),
  authorName: text("author_name").notNull(),
  categoryId: uuid("category_id").references(() => blogCategories.id, { onDelete: "restrict" }),
  contentHtml: text("content_html").notNull().default(""),
  contentText: text("content_text").notNull().default(""),
  status: text("status", { enum: ["draft", "scheduled", "published", "unpublished"] }).notNull().default("draft"),
  isActive: boolean("is_active").notNull().default(true),
  isFeatured: boolean("is_featured").notNull().default(false),
  displayOrder: integer("display_order").notNull().default(0),
  bannerMediaId: uuid("banner_media_id").references((): AnyPgColumn => blogMedia.id, { onDelete: "restrict" }),
  socialMediaId: uuid("social_media_id").references((): AnyPgColumn => blogMedia.id, { onDelete: "restrict" }),
  banner: jsonb("banner").$type<BlogBannerConfig>().notNull().default({
    title: "", subtitle: "", align: "left", position: "bottom", imagePosition: "center",
    textColor: "#ffffff", overlayColor: "#000000", overlayOpacity: 0.35,
  }),
  seo: jsonb("seo").$type<BlogSeoConfig>().notNull().default({
    title: "", description: "", keywords: "", canonicalUrl: null, ogTitle: "", ogDescription: "",
  }),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  version: integer("version").notNull().default(0),
}, t => [
  uniqueIndex("blog_live_slug_unique").on(t.slug).where(sql`${t.deletedAt} IS NULL`),
  index("blog_public_order_idx").on(t.status, t.isActive, t.isFeatured, t.displayOrder, t.publishedAt),
  index("blog_category_idx").on(t.categoryId),
  index("blog_scheduling_idx").on(t.scheduledAt).where(sql`${t.status} = 'scheduled' AND ${t.deletedAt} IS NULL`),
  check("blog_status_valid", sql`${t.status} IN ('draft','scheduled','published','unpublished')`),
  check("blog_order_nonnegative", sql`${t.displayOrder} >= 0`),
  check("blog_schedule_required", sql`${t.status} <> 'scheduled' OR ${t.scheduledAt} IS NOT NULL`),
]);
export const blogMedia = pgTable("blog_media", {
  id: uuid("id").primaryKey().defaultRandom(),
  postId: uuid("post_id").notNull().references((): AnyPgColumn => blogPosts.id, { onDelete: "restrict" }),
  uploadedBy: text("uploaded_by").notNull().references(() => appUsers.clerkUserId, { onDelete: "restrict" }),
  objectPath: text("object_path").notNull().unique(),
  temporaryObjectPath: text("temporary_object_path"),
  name: text("name").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  width: integer("width"),
  height: integer("height"),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [index("blog_media_post_idx").on(t.postId)]);
export const blogTags = pgTable("blog_tags", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  normalizedName: text("normalized_name").notNull().unique(),
});
export const blogPostTags = pgTable("blog_post_tags", {
  postId: uuid("post_id").notNull().references(() => blogPosts.id, { onDelete: "restrict" }),
  tagId: uuid("tag_id").notNull().references(() => blogTags.id, { onDelete: "restrict" }),
}, t => [primaryKey({ columns: [t.postId, t.tagId] })]);
export const blogPublicationEvents = pgTable("blog_publication_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  postId: uuid("post_id").notNull().references(() => blogPosts.id, { onDelete: "restrict" }),
  actorId: text("actor_id").references(() => appUsers.clerkUserId, { onDelete: "restrict" }),
  action: text("action").notNull(),
  title: text("title").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [index("blog_publication_time_idx").on(t.createdAt)]);
export const blogViews = pgTable("blog_views", {
  id: uuid("id").primaryKey().defaultRandom(),
  postId: uuid("post_id").notNull().references(() => blogPosts.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [index("blog_views_post_time_idx").on(t.postId, t.createdAt)]);
export type StoredBlogPost = typeof blogPosts.$inferSelect;
