import { randomBytes } from "node:crypto";
import { Router, type IRouter, type Request, type Response } from "express";
import { canRecordCommunityPageVisit, recordCommunityPageVisit } from "../lib/community-page-activity";
import { Readable } from "node:stream";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod/v4";
import { db, blogCategories, blogPosts, blogMedia, blogViews, blogPublicationEvents, adminActivity, footerSettings, officialSocialAccounts } from "@workspace/db";
import {
  CreateAdminBlogPostBody, UpdateAdminBlogPostBody, DeleteAdminBlogPostBody,
  CreateAdminBlogCategoryBody, UpdateAdminBlogCategoryBody, RequestAdminBlogMediaUploadBody,
  CreateAdminBlogPostResponse, UpdateAdminBlogPostResponse, GetAdminBlogPostResponse,
  GetPublicBlogPostResponse, ListPublicBlogPostsResponse, ListAdminBlogPostsResponse, GetAdminBlogAnalyticsResponse,
  type BlogPostDetail,
} from "@workspace/api-zod";
import { requireAdmin } from "../lib/authz";
import { HttpError } from "../middlewares/errors";
import { blogQuery, blogViewsFor, getStoredBlog, listBlogs, publishDueBlogs, readBlogArticle, saveBlog, visibleBlog } from "../lib/blog-service";
import { blogStorage } from "../lib/blog-storage";
import { createProjectAssetReadUrl } from "../lib/project-asset-storage";
import { escapeHtml, renderBlogDocument, type BlogDocumentData } from "../lib/blog-document";
declare const __BLOG_PREVIEW_LOGO__: string;

const uuid = z.string().uuid();
function id(value: unknown): string {
  const parsed = uuid.safeParse(value);
  if (!parsed.success) throw new HttpError(400, "INVALID_BLOG_ID", "This blog or image identifier is invalid.");
  return parsed.data;
}
function body<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new HttpError(400, "INVALID_BLOG_INPUT", result.error.issues.map(i => `${i.path.join(".") || "Input"}: ${i.message}`).slice(0, 6).join("\n"));
  return result.data;
}
function postBody(value: unknown, update = false) {
  const parsed = body(update ? UpdateAdminBlogPostBody : CreateAdminBlogPostBody, value);
  for (const key of ["categoryId", "bannerMediaId", "socialMediaId"] as const) if (parsed[key]) id(parsed[key]);
  return parsed;
}
function blogOrigin(req: Request): string {
  // A request-derived origin works on the actual serving domain; never bake a
  // guessed production hostname or temporary preview hostname into saved posts.
  const host = req.get("x-forwarded-host")?.split(",")[0]?.trim() || req.get("host");
  try {
    const url = new URL(`${req.protocol}://${host}`);
    if (url.username || url.password || !/^https?:$/.test(url.protocol) || !/^[a-zA-Z0-9.:[\]-]+$/.test(url.host)) throw new Error();
    return url.origin;
  } catch { throw new HttpError(400, "INVALID_SITE_HOST", "The website address could not be determined."); }
}
export async function blogDocumentData(database: typeof db, req: Request) {
  const [settingsRows, accounts] = await Promise.all([
    database.select().from(footerSettings).limit(1),
    database.select().from(officialSocialAccounts)
      .where(eq(officialSocialAccounts.active, true))
      .orderBy(asc(officialSocialAccounts.sortOrder), asc(officialSocialAccounts.createdAt)),
  ]);
  const settings = settingsRows[0];
  const officialSocialLinks = await Promise.all(accounts.map(async (account) => {
    let safeUrl: string | null = null;
    try {
      const parsed = new URL(account.url);
      if (parsed.protocol === "https:" && !parsed.username && !parsed.password) safeUrl = parsed.href;
    } catch { /* Do not emit malformed or unsafe persisted destinations. */ }
    if (!safeUrl) return null;
    const iconUrl = account.iconPath
      ? await createProjectAssetReadUrl(account.iconPath, "official-social-accounts").catch(() => null)
      : null;
    return {
      id: account.id,
      platform: account.platform,
      accountName: account.accountName,
      url: safeUrl,
      iconKey: account.iconKey,
      iconUrl,
    };
  }));
  return {
    origin: blogOrigin(req), nonce: randomBytes(18).toString("base64"),
    previewLogoDataUrl: typeof __BLOG_PREVIEW_LOGO__ === "string" ? __BLOG_PREVIEW_LOGO__ : undefined,
    categories: await database.select().from(blogCategories).where(sql`EXISTS (SELECT 1 FROM ${blogPosts} WHERE ${blogPosts.categoryId}=${blogCategories.id} AND ${visibleBlog})`).orderBy(asc(blogCategories.name)),
    telegramChannelUrl: settings?.telegramChannelUrl ?? null, telegramGroupUrl: settings?.telegramGroupUrl ?? null,
    officialSocialAccounts: officialSocialLinks.filter((account): account is NonNullable<typeof account> => account !== null),
  };
}
function htmlHeaders(res: Response, nonce: string, preview = false) {
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Content-Security-Policy", `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' https: data:; font-src 'self' data: https://fonts.gstatic.com; frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com; object-src 'none'; base-uri 'self'; frame-ancestors ${preview ? "'self'" : "'none'"}; form-action 'self'`);
  res.setHeader("X-Content-Type-Options", "nosniff");
}
export function createBlogRouter(database: typeof db = db, storage = blogStorage): IRouter {
  const router = Router();
  router.use("/admin/blog", async (req, _res, next) => {
    await requireAdmin(req, database);
    next();
  });
  router.use(["/blog", "/admin/blog"], async (_req, _res, next) => {
    await publishDueBlogs(database);
    next();
  });
  router.get("/blog/posts", async (req, res) => {
    const query = body(blogQuery, req.query);
    res.json(ListPublicBlogPostsResponse.parse(await listBlogs(database, query)));
  });
  router.get("/blog/posts/:slug", async (req, res) => {
    res.json(GetPublicBlogPostResponse.parse(await readBlogArticle(database, String(req.params.slug))));
  });
  router.get("/blog/categories", async (_req, res) => {
    const categories = await database.selectDistinct({ id: blogCategories.id, name: blogCategories.name, slug: blogCategories.slug })
      .from(blogCategories).innerJoin(blogPosts, and(eq(blogPosts.categoryId, blogCategories.id), visibleBlog)).orderBy(asc(blogCategories.name));
    res.json(categories);
  });
  router.get("/blog/media/:mediaId", async (req, res) => {
    const [media] = await database.select().from(blogMedia).where(and(eq(blogMedia.id, id(req.params.mediaId)), sql`${blogMedia.confirmedAt} IS NOT NULL`));
    if (!media) throw new HttpError(404, "BLOG_MEDIA_NOT_FOUND", "The blog image is unavailable.");
    const [publicPost] = await database.select({ id: blogPosts.id }).from(blogPosts).where(and(eq(blogPosts.id, media.postId), visibleBlog));
    if (!publicPost) {
      await requireAdmin(req, database);
      await getStoredBlog(database, media.postId);
    }
    const signedUrl = await storage.read(media.objectPath, media.postId);
    const upstream = await fetch(signedUrl, { signal: AbortSignal.timeout(20_000) });
    if (!upstream.ok || !upstream.body) throw new HttpError(503, "BLOG_MEDIA_UNAVAILABLE", "This image could not be loaded. Please retry.");
    res.type(media.contentType).setHeader("Cache-Control", "private, max-age=60");
    Readable.fromWeb(upstream.body as import("node:stream/web").ReadableStream).on("error", err => res.destroy(err)).pipe(res);
  });
  router.get("/admin/blog/posts", async (req, res) => {
    res.json(ListAdminBlogPostsResponse.parse(await listBlogs(database, body(blogQuery, req.query), true)));
  });
  router.post("/admin/blog/posts", async (req, res) => {
    const admin = await requireAdmin(req, database);
    res.status(201).json(CreateAdminBlogPostResponse.parse(await saveBlog(database, postBody(req.body), admin.clerkUserId)));
  });
  router.get("/admin/blog/posts/:postId", async (req, res) => {
    res.json(GetAdminBlogPostResponse.parse((await blogViewsFor(database, [await getStoredBlog(database, id(req.params.postId))], true))[0]));
  });
  router.put("/admin/blog/posts/:postId", async (req, res) => {
    const admin = await requireAdmin(req, database);
    res.json(UpdateAdminBlogPostResponse.parse(await saveBlog(database, postBody(req.body, true), admin.clerkUserId, id(req.params.postId))));
  });
  router.delete("/admin/blog/posts/:postId", async (req, res) => {
    const admin = await requireAdmin(req, database), postId = id(req.params.postId);
    const input = body(DeleteAdminBlogPostBody, req.body);
    await database.transaction(async tx => {
      const [old] = await tx.select().from(blogPosts).where(and(eq(blogPosts.id, postId), isNull(blogPosts.deletedAt))).for("update");
      if (!old) throw new HttpError(404, "BLOG_POST_NOT_FOUND", "This post is no longer available.");
      if (old.version !== input.expectedVersion) throw new HttpError(409, "BLOG_EDIT_CONFLICT", "This post changed. Reload it before confirming deletion.");
      await tx.update(blogPosts).set({ deletedAt: new Date(), status: "unpublished", isActive: false, version: old.version + 1 }).where(eq(blogPosts.id, postId));
      await tx.insert(blogPublicationEvents).values({ postId, actorId: admin.clerkUserId, action: "deleted", title: old.title });
      await tx.insert(adminActivity).values({ actorUserId: admin.clerkUserId, action: "blog.deleted", targetId: postId });
    });
    res.json({ deleted: true });
  });
  router.get("/admin/blog/posts/:postId/preview", async (req, res) => {
    const post = (await blogViewsFor(database, [await getStoredBlog(database, id(req.params.postId))], true))[0] as BlogPostDetail;
    // Give the sandbox an opaque origin while still allowing supported video
    // players. Its private images use scoped, short-lived read URLs rather than
    // depending on cookies in a same-origin, script-capable iframe.
    const needed = (post.media ?? []).filter(m => m.id === post.banner?.id || m.id === post.socialImage?.id || post.contentHtml.includes(m.url));
    const assets = needed.length ? await database.select().from(blogMedia).where(and(eq(blogMedia.postId, post.id), inArray(blogMedia.id, needed.map(m => m.id)), sql`${blogMedia.confirmedAt} IS NOT NULL`)) : [];
    const previewUrls = new Map(await Promise.all(assets.map(async m => [m.id, await storage.read(m.objectPath, post.id)] as const)));
    post.contentHtml = post.contentHtml.replace(/src="\/api\/blog\/media\/([0-9a-f-]{36})"/gi, (original, mediaId: string) => {
      const url = previewUrls.get(mediaId);
      return url ? `src="${escapeHtml(url)}"` : original;
    });
    if (post.banner && previewUrls.has(post.banner.id)) post.banner = { ...post.banner, url: previewUrls.get(post.banner.id)! };
    if (post.socialImage && previewUrls.has(post.socialImage.id)) post.socialImage = { ...post.socialImage, url: previewUrls.get(post.socialImage.id)! };
    const shared = await blogDocumentData(database, req);
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.json({ html: renderBlogDocument({ ...shared, kind: "article", preview: true, article: { post, related: [], previous: null, next: null } }) });
  });
  router.post("/admin/blog/posts/:postId/media", async (req, res) => {
    const admin = await requireAdmin(req, database), postId = id(req.params.postId);
    const input = body(RequestAdminBlogMediaUploadBody, req.body);
    await getStoredBlog(database, postId);
    const upload = await storage.upload(postId);
    const [media] = await database.insert(blogMedia).values({
      postId, uploadedBy: admin.clerkUserId, objectPath: upload.objectPath, ...input,
    }).returning();
    res.status(201).json({ mediaId: media!.id, uploadURL: upload.uploadURL });
  });
  router.post("/admin/blog/media/:mediaId/confirm", async (req, res) => {
    const mediaId = id(req.params.mediaId);
    const result = await database.transaction(async tx => {
      const [media] = await tx.select().from(blogMedia).where(eq(blogMedia.id, mediaId)).for("update");
      if (!media) throw new HttpError(404, "BLOG_MEDIA_NOT_FOUND", "This upload could not be found.");
      const [post] = await tx.select().from(blogPosts).where(and(eq(blogPosts.id, media.postId), isNull(blogPosts.deletedAt))).for("key share");
      if (!post) throw new HttpError(404, "BLOG_POST_NOT_FOUND", "The blog for this upload is no longer available.");
      if (media.confirmedAt) return media;
      const verified = await storage.confirm(media);
      const [confirmed] = await tx.update(blogMedia).set({ ...verified, temporaryObjectPath: storage === blogStorage ? media.objectPath : null }).where(eq(blogMedia.id, mediaId)).returning();
      return confirmed!;
    });
    res.json({ id: result.id, url: `/api/blog/media/${result.id}`, name: result.name, width: result.width, height: result.height, size: result.size, contentType: result.contentType });
  });
  router.get("/admin/blog/categories", async (_req, res) => {
    res.json(await database.select().from(blogCategories).orderBy(asc(blogCategories.name)));
  });
  router.post("/admin/blog/categories", async (req, res) => {
    const input = body(CreateAdminBlogCategoryBody, req.body);
    if (!input.name.trim()) throw new HttpError(400, "INVALID_BLOG_CATEGORY", "Enter a category name.");
    const [category] = await database.insert(blogCategories).values({ ...input, name: input.name.trim() }).returning();
    res.status(201).json(category);
  });
  router.put("/admin/blog/categories/:categoryId", async (req, res) => {
    const input = body(UpdateAdminBlogCategoryBody, req.body);
    if (!input.name.trim()) throw new HttpError(400, "INVALID_BLOG_CATEGORY", "Enter a category name.");
    const [category] = await database.update(blogCategories).set({ ...input, name: input.name.trim() }).where(eq(blogCategories.id, id(req.params.categoryId))).returning();
    if (!category) throw new HttpError(404, "BLOG_CATEGORY_NOT_FOUND", "This category no longer exists.");
    res.json(category);
  });
  router.delete("/admin/blog/categories/:categoryId", async (req, res) => {
    const categoryId = id(req.params.categoryId);
    await database.transaction(async tx => {
      const [category] = await tx.select().from(blogCategories).where(eq(blogCategories.id, categoryId)).for("update");
      if (!category) throw new HttpError(404, "BLOG_CATEGORY_NOT_FOUND", "This category no longer exists.");
      const [used] = await tx.select({ id: blogPosts.id }).from(blogPosts).where(and(eq(blogPosts.categoryId, categoryId), isNull(blogPosts.deletedAt))).limit(1);
      if (used) throw new HttpError(409, "BLOG_CATEGORY_IN_USE", "Move this category's posts to another category before deleting it.");
      await tx.update(blogPosts).set({ categoryId: null }).where(and(eq(blogPosts.categoryId, categoryId), sql`${blogPosts.deletedAt} IS NOT NULL`));
      await tx.delete(blogCategories).where(eq(blogCategories.id, categoryId));
    });
    res.json({ deleted: true });
  });
  router.get("/admin/blog/analytics", async (_req, res) => {
    const [total] = await database.select({ count: sql<number>`count(*)::int` }).from(blogViews);
    const ranked = await database.select({ post: blogPosts, views: sql<number>`count(${blogViews.id})::int` }).from(blogPosts)
      .leftJoin(blogViews, eq(blogViews.postId, blogPosts.id)).where(isNull(blogPosts.deletedAt))
      .groupBy(blogPosts.id).orderBy(desc(sql`count(${blogViews.id})`), desc(blogPosts.publishedAt)).limit(10);
    const recent = await database.select().from(blogPosts).where(and(isNull(blogPosts.deletedAt), sql`${blogPosts.publishedAt} IS NOT NULL`)).orderBy(desc(blogPosts.publishedAt)).limit(10);
    const events = await database.select().from(blogPublicationEvents).orderBy(desc(blogPublicationEvents.createdAt)).limit(50);
    res.json(GetAdminBlogAnalyticsResponse.parse({
      totalViews: total!.count, mostViewed: await blogViewsFor(database, ranked.map(r => r.post)),
      recentlyPublished: await blogViewsFor(database, recent),
      activity: events.map(e => ({ id: e.id, postId: e.postId, title: e.title, action: e.action, createdAt: e.createdAt.toISOString() })),
      definition: "Recorded article page requests, not unique or verified readers. Known bots, previews, HEAD requests and DNT/GPC requests are excluded. Deleted-post view history is retained in the total.",
    }));
  });
  // Translate constraint races into actionable feedback; never expose SQL or internals.
  router.use((err: unknown, _req: Request, _res: Response, next: (err: unknown) => void) => {
    const cause = err as { code?: string; cause?: { code?: string } };
    const code = cause?.code ?? cause?.cause?.code;
    if (code === "23505") return next(new HttpError(409, "BLOG_DUPLICATE", "That blog slug or category already exists. Choose a unique value and try again."));
    if (code === "23503") return next(new HttpError(409, "BLOG_REFERENCE_CHANGED", "A linked category or image changed. Reload the available options and try again."));
    next(err);
  });
  return router;
}
export function createBlogPagesRouter(database: typeof db = db): IRouter {
  const router = Router();
  router.use(["/blog", "/sitemap.xml", "/robots.txt", "/api/blog/sitemap"], async (_req, _res, next) => { await publishDueBlogs(database); next(); });
  router.get("/blog", async (req, res) => {
    const query = body(blogQuery, req.query), shared = await blogDocumentData(database, req);
    const data: BlogDocumentData = { ...shared, kind: "listing", ...query, page: await listBlogs(database, query) };
    htmlHeaders(res, shared.nonce);
    const html = renderBlogDocument(data);
    if (canRecordCommunityPageVisit(req)) {
      await database.transaction(async (tx) => { await recordCommunityPageVisit(tx, req, "blog_viewed"); });
    }
    res.type("html").send(html);
  });
  router.get("/blog/:slug", async (req, res) => {
    const article = await readBlogArticle(database, String(req.params.slug)), shared = await blogDocumentData(database, req);
    const html = renderBlogDocument({ ...shared, kind: "article", article });
    htmlHeaders(res, shared.nonce);
    if (canRecordCommunityPageVisit(req)) {
      await database.transaction(async (tx) => {
        await tx.insert(blogViews).values({ postId: article.post.id });
        await recordCommunityPageVisit(tx, req, "blog_viewed");
      });
    }
    res.type("html").send(html);
  });
  router.get("/sitemap.xml", async (req, res) => {
    const [total] = await database.select({ count: sql<number>`count(*)::int` }).from(blogPosts).where(visibleBlog);
    const origin = blogOrigin(req), pages = Math.max(1, Math.ceil(total!.count / 5000));
    res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Array.from({ length: pages }, (_, i) => `<sitemap><loc>${origin}/api/blog/sitemap/${i}</loc></sitemap>`).join("")}</sitemapindex>`);
  });
  router.get("/api/blog/sitemap/:page", async (req, res) => {
    const page = z.coerce.number().int().min(0).max(100000).safeParse(req.params.page);
    if (!page.success) throw new HttpError(400, "INVALID_SITEMAP_PAGE", "Invalid sitemap page.");
    const posts = await database.select({ slug: blogPosts.slug, updatedAt: blogPosts.updatedAt }).from(blogPosts).where(visibleBlog).orderBy(asc(blogPosts.id)).limit(5000).offset(page.data * 5000);
    const origin = blogOrigin(req);
    const urls = [...(page.data === 0 ? ["/", "/blog", "/discover", "/calendar"].map(path => `<url><loc>${origin}${path}</loc></url>`) : []),
      ...posts.map(p => `<url><loc>${origin}/blog/${p.slug}</loc><lastmod>${p.updatedAt.toISOString()}</lastmod></url>`)];
    res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join("")}</urlset>`);
  });
  router.get("/robots.txt", (req, res) => {
    res.type("text/plain").send(`User-agent: *\nAllow: /\nDisallow: /api/admin/\nDisallow: /auth/\nSitemap: ${blogOrigin(req)}/sitemap.xml\n`);
  });
  router.use(async (err: unknown, req: Request, res: Response, next: (error: unknown) => void) => {
    if (!req.path.startsWith("/blog") || !(err instanceof HttpError) || ![400, 404].includes(err.status)) {
      next(err);
      return;
    }
    try {
      const shared = await blogDocumentData(database, req);
      htmlHeaders(res, shared.nonce);
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
      res.status(err.status).type("html").send(renderBlogDocument({
        ...shared, kind: "listing", notice: err.message,
        page: { items: [], featured: [], latest: [], total: 0, page: 1, pageSize: 9 },
      }));
    } catch (error) { next(error); }
  });
  return router;
}
export default createBlogRouter();
