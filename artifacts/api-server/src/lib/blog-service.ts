import { and, asc, desc, eq, ilike, inArray, isNull, lte, ne, or, sql, type SQL } from "drizzle-orm";
import sanitizeHtml from "sanitize-html";
import { z } from "zod/v4";
import { db, blogPosts, blogCategories, blogMedia, blogTags, blogPostTags, blogViews, blogPublicationEvents, adminActivity, type StoredBlogPost } from "@workspace/db";
import type { BlogPost, BlogPostDetail, BlogPostInput, BlogPage, BlogArticle } from "@workspace/api-zod";
import { HttpError } from "../middlewares/errors";
import { logger } from "./logger";
import { cleanupBlogUploads } from "./blog-storage";

type QueryDb = Pick<typeof db, "select" | "insert" | "update" | "delete" | "execute">;
export const visibleBlog = and(eq(blogPosts.status, "published"), eq(blogPosts.isActive, true), isNull(blogPosts.deletedAt));
export const blogQuery = z.object({
  search: z.string().trim().max(120).default(""),
  category: z.string().max(120).optional(),
  status: z.enum(["draft", "scheduled", "published", "unpublished"]).optional(),
  sort: z.enum(["custom", "latest", "oldest"]).default("custom"),
  page: z.coerce.number().int().min(1).max(100000).default(1),
});
export function safeBlogUrl(value: string | null | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error();
    return parsed.href;
  } catch { throw new HttpError(400, "INVALID_BLOG_URL", "Use a complete HTTPS URL without embedded credentials."); }
}
export function sanitizeBlogHtml(value: string): string {
  return sanitizeHtml(value, {
    allowedTags: ["h1", "h2", "h3", "h4", "p", "br", "strong", "b", "em", "i", "u", "s", "span", "ul", "ol", "li", "a", "figure", "figcaption", "img", "blockquote", "hr", "table", "thead", "tbody", "tr", "th", "td", "iframe", "div", "code", "pre"],
    allowedAttributes: {
      "*": ["style"], a: ["href", "target", "rel"],
      img: ["src", "alt", "title", "width", "height", "loading"],
      iframe: ["src", "title", "allowfullscreen", "loading", "referrerpolicy", "width", "height"],
      td: ["colspan", "rowspan"], th: ["colspan", "rowspan"],
      div: ["data-youtube-video"],
    },
    allowedStyles: { "*": {
      color: [/^#[0-9a-f]{3,8}$/i, /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/],
      "text-align": [/^(left|right|center|justify)$/],
    } },
    allowedSchemes: ["https", "http", "mailto"],
    allowProtocolRelative: false,
    allowedIframeHostnames: ["www.youtube.com", "www.youtube-nocookie.com", "player.vimeo.com"],
    allowIframeRelativeUrls: false,
    transformTags: {
      a: (_tag, attrs) => ({ tagName: "a", attribs: { ...attrs, target: "_blank", rel: "noopener noreferrer" } }),
      img: (_tag, attrs) => ({ tagName: "img", attribs: { ...attrs, loading: "lazy" } }),
      iframe: (_tag, attrs) => {
        let src = "";
        try {
          const url = new URL(attrs.src ?? "");
          if (url.protocol === "https:" && !url.username && !url.password
            && ((["www.youtube.com", "www.youtube-nocookie.com"].includes(url.hostname) && /^\/embed\/[A-Za-z0-9_-]+$/.test(url.pathname))
              || (url.hostname === "player.vimeo.com" && /^\/video\/\d+$/.test(url.pathname)))) src = url.href;
        } catch { /* Unsupported embeds are removed, never executed. */ }
        return { tagName: "iframe", attribs: { src, title: attrs.title || "Embedded video", loading: "lazy", allowfullscreen: "", referrerpolicy: "strict-origin-when-cross-origin" } };
      },
    },
    exclusiveFilter: frame => frame.tag === "iframe" && !frame.attribs.src,
  });
}
export function blogPlainText(html: string): string {
  return sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} }).trim();
}
export async function publishDueBlogs(database: typeof db = db, now = new Date()): Promise<number> {
  return database.transaction(async tx => {
    const due = await tx.update(blogPosts).set({
      status: "published", publishedAt: sql`coalesce(${blogPosts.publishedAt}, ${now})`,
      updatedAt: now, version: sql`${blogPosts.version} + 1`,
    }).where(and(eq(blogPosts.status, "scheduled"), isNull(blogPosts.deletedAt), lte(blogPosts.scheduledAt, now))).returning();
    if (due.length) await tx.insert(blogPublicationEvents).values(due.map(p => ({
      postId: p.id, title: p.title, action: "scheduled_publish", createdAt: now,
    })));
    return due.length;
  });
}
export function startBlogPublisher(): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await publishDueBlogs(); await cleanupBlogUploads(); } catch (err) { logger.error({ err }, "Scheduled blog publication failed; the next cycle will retry"); }
    finally { running = false; }
  };
  void tick();
  const timer = setInterval(() => void tick(), 30_000);
  timer.unref();
  return () => clearInterval(timer);
}
export async function blogViewsFor(database: QueryDb, posts: StoredBlogPost[], details = false): Promise<(BlogPost & { contentHtml?: string })[]> {
  if (!posts.length) return [];
  const ids = posts.map(p => p.id);
  const [categories, media, tags, views] = await Promise.all([
    database.select().from(blogCategories),
    database.select().from(blogMedia).where(and(inArray(blogMedia.postId, ids), sql`${blogMedia.confirmedAt} IS NOT NULL`)),
    database.select({ postId: blogPostTags.postId, name: blogTags.name }).from(blogPostTags)
      .innerJoin(blogTags, eq(blogTags.id, blogPostTags.tagId)).where(inArray(blogPostTags.postId, ids)).orderBy(asc(blogTags.name)),
    database.select({ postId: blogViews.postId, count: sql<number>`count(*)::int` }).from(blogViews)
      .where(inArray(blogViews.postId, ids)).groupBy(blogViews.postId),
  ]);
  const viewMedia = (m: typeof blogMedia.$inferSelect) => ({
    id: m.id, name: m.name, url: `/api/blog/media/${m.id}`, width: m.width!, height: m.height!, size: m.size, contentType: m.contentType,
  });
  return posts.map(p => {
    const banner = media.find(m => m.id === p.bannerMediaId);
    const social = media.find(m => m.id === p.socialMediaId);
    return {
      id: p.id, title: p.title, slug: p.slug, excerpt: p.excerpt, authorName: p.authorName,
      status: p.status, isActive: p.isActive, isFeatured: p.isFeatured, displayOrder: p.displayOrder,
      categoryId: p.categoryId, category: categories.find(c => c.id === p.categoryId) ?? null,
      tags: tags.filter(t => t.postId === p.id).map(t => t.name),
      banner: banner ? viewMedia(banner) : null, socialMediaId: p.socialMediaId, socialImage: social ? viewMedia(social) : null,
      createdAt: p.createdAt.toISOString(), updatedAt: p.updatedAt.toISOString(),
      publishedAt: p.publishedAt?.toISOString() ?? null, scheduledAt: p.scheduledAt?.toISOString() ?? null,
      version: p.version, views: views.find(v => v.postId === p.id)?.count ?? 0,
      bannerTitle: p.banner.title, bannerSubtitle: p.banner.subtitle, bannerAlign: p.banner.align,
      bannerPosition: p.banner.position, bannerImagePosition: p.banner.imagePosition,
      bannerTextColor: p.banner.textColor, bannerOverlayColor: p.banner.overlayColor, bannerOverlayOpacity: p.banner.overlayOpacity,
      seoTitle: p.seo.title, metaDescription: p.seo.description, focusKeywords: p.seo.keywords,
      canonicalUrl: p.seo.canonicalUrl, ogTitle: p.seo.ogTitle, ogDescription: p.seo.ogDescription,
      ...(details ? { contentHtml: p.contentHtml, media: media.filter(m => m.postId === p.id).map(viewMedia) } : {}),
    };
  });
}
export async function getStoredBlog(database: QueryDb, id: string) {
  const [post] = await database.select().from(blogPosts).where(and(eq(blogPosts.id, id), isNull(blogPosts.deletedAt)));
  if (!post) throw new HttpError(404, "BLOG_POST_NOT_FOUND", "This blog post is not available.");
  return post;
}
export async function listBlogs(database: QueryDb, input: z.infer<typeof blogQuery>, admin = false): Promise<BlogPage> {
  const clauses: (SQL | undefined)[] = [admin ? isNull(blogPosts.deletedAt) : visibleBlog];
  if (input.category) {
    const [category] = await database.select().from(blogCategories).where(or(eq(blogCategories.slug, input.category), sql`${blogCategories.id}::text = ${input.category}`));
    clauses.push(category ? eq(blogPosts.categoryId, category.id) : sql`false`);
  }
  if (admin && input.status) clauses.push(eq(blogPosts.status, input.status));
  if (input.search) {
    const q = `%${input.search.replace(/[\\%_]/g, "\\$&")}%`;
    clauses.push(or(ilike(blogPosts.title, q), ilike(blogPosts.slug, q), ilike(blogPosts.authorName, q), ilike(blogPosts.excerpt, q), ilike(blogPosts.contentText, q),
      sql`exists (select 1 from ${blogPostTags} bt join ${blogTags} t on t.id=bt.tag_id where bt.post_id=${blogPosts.id} and t.name ilike ${q})`));
  }
  const where = and(...clauses);
  const order = input.sort === "oldest" ? [asc(blogPosts.publishedAt), asc(blogPosts.createdAt), asc(blogPosts.id)]
    : input.sort === "latest" ? [desc(blogPosts.publishedAt), desc(blogPosts.createdAt), asc(blogPosts.id)]
    : [desc(blogPosts.isFeatured), asc(blogPosts.displayOrder), desc(blogPosts.publishedAt), desc(blogPosts.createdAt), asc(blogPosts.id)];
  const pageSize = admin ? 20 : 9;
  const [rows, totals, featured, latest] = await Promise.all([
    database.select().from(blogPosts).where(where).orderBy(...order).limit(pageSize).offset((input.page - 1) * pageSize),
    database.select({ count: sql<number>`count(*)::int` }).from(blogPosts).where(where),
    admin ? Promise.resolve([]) : database.select().from(blogPosts).where(and(where, eq(blogPosts.isFeatured, true))).orderBy(asc(blogPosts.displayOrder), desc(blogPosts.publishedAt)).limit(1),
    admin ? Promise.resolve([]) : database.select().from(blogPosts).where(where).orderBy(desc(blogPosts.publishedAt), asc(blogPosts.id)).limit(3),
  ]);
  const all = await blogViewsFor(database, [...new Map([...rows, ...featured, ...latest].map(p => [p.id, p])).values()]);
  const pick = (source: StoredBlogPost[]) => source.map(p => all.find(v => v.id === p.id)!);
  return { items: pick(rows), total: totals[0]!.count, page: input.page, pageSize, featured: pick(featured), latest: pick(latest) };
}
export async function readBlogArticle(database: QueryDb, slug: string): Promise<BlogArticle> {
  const [post] = await database.select().from(blogPosts).where(and(visibleBlog, eq(blogPosts.slug, slug)));
  if (!post) throw new HttpError(404, "BLOG_POST_NOT_FOUND", "This article is not available.");
  const published = post.publishedAt ?? post.createdAt;
  const [related, before, after] = await Promise.all([
    database.select().from(blogPosts).where(and(visibleBlog, ne(blogPosts.id, post.id), post.categoryId ? eq(blogPosts.categoryId, post.categoryId) : undefined))
      .orderBy(desc(blogPosts.publishedAt), asc(blogPosts.id)).limit(3),
    database.select().from(blogPosts).where(and(visibleBlog, sql`(${blogPosts.publishedAt}, ${blogPosts.id}) < (${published}, ${post.id}::uuid)`))
      .orderBy(desc(blogPosts.publishedAt), desc(blogPosts.id)).limit(1),
    database.select().from(blogPosts).where(and(visibleBlog, sql`(${blogPosts.publishedAt}, ${blogPosts.id}) > (${published}, ${post.id}::uuid)`))
      .orderBy(asc(blogPosts.publishedAt), asc(blogPosts.id)).limit(1),
  ]);
  const mapped = await blogViewsFor(database, [...new Map([post, ...related, ...before, ...after].map(p => [p.id, p])).values()], true);
  return {
    post: mapped.find(p => p.id === post.id) as BlogPostDetail,
    related: related.map(p => mapped.find(v => v.id === p.id)!),
    previous: before[0] ? mapped.find(p => p.id === before[0]!.id)! : null,
    next: after[0] ? mapped.find(p => p.id === after[0]!.id)! : null,
  };
}
export async function saveBlog(database: typeof db, input: BlogPostInput, actorId: string, id?: string, now = new Date()): Promise<BlogPostDetail> {
  const contentHtml = sanitizeBlogHtml(input.contentHtml);
  const title = input.title.trim(), authorName = input.authorName.trim(), excerpt = input.excerpt.trim();
  if (!title || !authorName) throw new HttpError(400, "BLOG_FIELDS_REQUIRED", "Enter the blog title and author name.");
  const scheduledAt = input.status === "scheduled" && input.scheduledAt ? new Date(input.scheduledAt) : null;
  if (input.status === "scheduled" && (!scheduledAt || !Number.isFinite(scheduledAt.getTime()) || scheduledAt <= now)) {
    throw new HttpError(400, "BLOG_SCHEDULE_INVALID", "Choose a publication date and time in the future.");
  }
  const canonicalUrl = safeBlogUrl(input.canonicalUrl);
  const result = await database.transaction(async tx => {
    let old: StoredBlogPost | undefined;
    if (id) {
      [old] = await tx.select().from(blogPosts).where(and(eq(blogPosts.id, id), isNull(blogPosts.deletedAt))).for("update");
      if (!old) throw new HttpError(404, "BLOG_POST_NOT_FOUND", "This post is no longer available.");
      if (input.expectedVersion !== old.version) throw new HttpError(409, "BLOG_EDIT_CONFLICT", "This post changed while you were editing. Keep your edits, then reload the current version before saving.");
    }
    if (input.categoryId) {
      const [category] = await tx.select().from(blogCategories).where(eq(blogCategories.id, input.categoryId)).for("key share");
      if (!category) throw new HttpError(400, "BLOG_CATEGORY_NOT_FOUND", "Choose an existing blog category.");
    }
    const media = id ? await tx.select().from(blogMedia).where(and(eq(blogMedia.postId, id), sql`${blogMedia.confirmedAt} IS NOT NULL`)) : [];
    const imageIds = [...contentHtml.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)].map(match => match[1]);
    for (const path of imageIds) if (!media.some(m => path === `/api/blog/media/${m.id}`)) {
      throw new HttpError(400, "BLOG_IMAGE_NOT_VERIFIED", "Upload and confirm article images in this blog before inserting them.");
    }
    for (const mediaId of [input.bannerMediaId, input.socialMediaId]) if (mediaId && !media.some(m => m.id === mediaId)) {
      throw new HttpError(400, "BLOG_IMAGE_NOT_VERIFIED", "Select a confirmed image uploaded for this blog.");
    }
    if (["published", "scheduled"].includes(input.status) && (!excerpt || !input.categoryId || !input.bannerMediaId || !blogPlainText(contentHtml))) {
      throw new HttpError(400, "BLOG_NOT_READY", "Before publishing or scheduling, add an introduction, category, confirmed banner image and article content.");
    }
    const values = {
      title, authorName, slug: input.slug, excerpt, categoryId: input.categoryId,
      contentHtml, contentText: blogPlainText(contentHtml), status: input.status,
      isActive: input.isActive, isFeatured: input.isFeatured, displayOrder: input.displayOrder,
      bannerMediaId: input.bannerMediaId, socialMediaId: input.socialMediaId ?? null,
      banner: {
        title: input.bannerTitle ?? "", subtitle: input.bannerSubtitle ?? "", align: input.bannerAlign ?? "left",
        position: input.bannerPosition ?? "bottom", imagePosition: input.bannerImagePosition ?? "center",
        textColor: input.bannerTextColor ?? "#ffffff", overlayColor: input.bannerOverlayColor ?? "#000000", overlayOpacity: input.bannerOverlayOpacity ?? 0.35,
      },
      seo: {
        title: input.seoTitle ?? "", description: input.metaDescription ?? "", keywords: input.focusKeywords ?? "",
        canonicalUrl, ogTitle: input.ogTitle ?? "", ogDescription: input.ogDescription ?? "",
      },
      scheduledAt, publishedAt: old?.publishedAt ?? (input.status === "published" ? now : null), updatedAt: now,
    };
    const [saved] = old
      ? await tx.update(blogPosts).set({ ...values, version: old.version + 1 }).where(eq(blogPosts.id, old.id)).returning()
      : await tx.insert(blogPosts).values({ ...values, authorId: actorId, createdAt: now }).returning();
    const action = !old ? `created_${saved!.status}` : old.status !== saved!.status ? saved!.status : old.isActive !== saved!.isActive ? saved!.isActive ? "activated" : "deactivated" : "updated";
    await tx.insert(blogPublicationEvents).values({ postId: saved!.id, actorId, title, action, createdAt: now });
    await tx.insert(adminActivity).values({ actorUserId: actorId, action: `blog.${action}`, targetId: saved!.id });
    await tx.delete(blogPostTags).where(eq(blogPostTags.postId, saved!.id));
    const names = [...new Map(input.tags.map(name => [name.trim().toLowerCase(), name.trim()])).entries()].filter(([key]) => key);
    if (names.length) {
      await tx.insert(blogTags).values(names.map(([normalizedName, name]) => ({ name, normalizedName }))).onConflictDoNothing();
      const tags = await tx.select().from(blogTags).where(inArray(blogTags.normalizedName, names.map(([key]) => key)));
      await tx.insert(blogPostTags).values(tags.map(t => ({ postId: saved!.id, tagId: t.id })));
    }
    return saved!;
  });
  return (await blogViewsFor(database, [result], true))[0] as BlogPostDetail;
}
