import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import pino from "pino";
import pinoHttp from "pino-http";
import request from "supertest";
import type { ExpressRequestWithAuth } from "@clerk/express";
import { eq } from "drizzle-orm";
import { createDatabase, pool, appUsers, blogPosts, blogMedia, blogViews } from "@workspace/db";
import { createBlogRouter, createBlogPagesRouter } from "../src/routes/blog";
import { blogQuery, publishDueBlogs, sanitizeBlogHtml, safeBlogUrl } from "../src/lib/blog-service";
import { readBlogImageBytes } from "../src/lib/blog-storage";
import { errorHandler } from "../src/middlewares/errors";

after(async () => { await pool.end(); });
test("blog HTML permits article formatting but strips executable content and unsupported embeds", () => {
  const html = sanitizeBlogHtml(`<h2 style="text-align:center;color:#ff0000;background:url(javascript:x)">Hello</h2>
    <table><tbody><tr><td>Cell</td></tr></tbody></table><figure><img src="/api/blog/media/123" onerror="alert(1)"><figcaption>A caption</figcaption></figure>
    <script>alert(1)</script><a href="javascript:alert(1)">bad</a>
    <iframe src="https://evil.example/embed/a" srcdoc="bad"></iframe>
    <iframe src="https://www.youtube-nocookie.com/embed/abcd123" onload="bad"></iframe>`);
  assert.match(html, /figcaption>A caption/);
  assert.match(html, /<table>/);
  assert.match(html, /text-align:center/);
  assert.match(html, /youtube-nocookie/);
  for (const unsafe of ["<script", "onerror", "onload", "javascript:", "evil.example", "srcdoc", "background:"]) assert.equal(html.includes(unsafe), false, unsafe);
  assert.equal(sanitizeBlogHtml('<iframe src="https://www.youtube.com/not-embed"></iframe>'), "");
  assert.throws(() => safeBlogUrl("https://name:pass@example.org"));
  assert.throws(() => safeBlogUrl("http://example.org"));
  assert.equal(safeBlogUrl(""), null);
  assert.equal(blogQuery.parse({ page: "2" }).page, 2);
  assert.equal(blogQuery.safeParse({ page: "-1" }).success, false);
});
test("image reads are bounded and invalid/non-image storage responses fail explicitly", async () => {
  assert.deepEqual(await readBlogImageBytes(new Response(new Uint8Array([1, 2, 3]))), Buffer.from([1, 2, 3]));
  await assert.rejects(readBlogImageBytes(new Response(null, { status: 404 })));
  await assert.rejects(readBlogImageBytes(new Response("x", { headers: { "content-length": String(6 * 1024 * 1024) } })));
  await assert.rejects(readBlogImageBytes(new Response(new Uint8Array(5 * 1024 * 1024 + 1))));
});
test("blog database lifecycle protects drafts, validates uploads, schedules publication, orders, reports real views and prevents stale changes", async () => {
  const namespace = `blog_${process.pid}_${randomUUID().replaceAll("-", "")}`;
  await pool.query(`CREATE SCHEMA "${namespace}"`);
  const fixture = createDatabase(process.env.DATABASE_URL!, { options: `-c search_path=${namespace}` });
  try {
    for (const table of ["app_users", "admin_activity", "footer_settings", "official_social_accounts", "blog_categories", "blog_posts", "blog_media", "blog_tags", "blog_post_tags", "blog_publication_events", "blog_views", "community_activities"]) {
      await fixture.pool.query(`CREATE TABLE "${table}" (LIKE public."${table}" INCLUDING ALL)`);
    }
    const database = fixture.db;
    await database.insert(appUsers).values([
      { clerkUserId: "blog-admin", role: "admin", emailVerifiedAt: new Date() },
      { clerkUserId: "blog-user", role: "user", emailVerifiedAt: new Date() },
      { clerkUserId: "blog-suspended", role: "admin", status: "suspended", emailVerifiedAt: new Date() },
    ]);
    const app = express();
    app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
    app.use(express.json({ limit: "1mb" }));
    app.use(((req, _res, next) => {
      (req as ExpressRequestWithAuth).auth = Object.assign(() => ({
        userId: req.get("x-test-user-id") ?? null, tokenType: "session_token",
      }), { [Symbol.for("@clerk/express.auth")]: true }) as ExpressRequestWithAuth["auth"];
      next();
    }) satisfies RequestHandler);
    app.use(createBlogPagesRouter(database));
    const storage = {
      upload: async (postId: string) => ({ uploadURL: "https://storage.example.invalid/upload", objectPath: `/objects/projects/blog-${postId}/${randomUUID()}` }),
      read: async () => "https://storage.example.invalid/read",
      confirm: async (m: typeof blogMedia.$inferSelect) => ({ objectPath: m.objectPath, width: 1200, height: 600, size: 123, contentType: "image/webp", confirmedAt: new Date() }),
    };
    app.use("/api", createBlogRouter(database, storage));
    app.use(errorHandler);
    const admin = { "x-test-user-id": "blog-admin" };
    for (const path of ["/posts", "/categories", "/analytics", `/posts/${randomUUID()}`, `/posts/${randomUUID()}/preview`]) {
      await request(app).get(`/api/admin/blog${path}`).expect(401);
      await request(app).get(`/api/admin/blog${path}`).set("x-test-user-id", "blog-user").expect(403);
      await request(app).get(`/api/admin/blog${path}`).set("x-test-user-id", "blog-suspended").expect(403);
    }
    await request(app).post("/api/admin/blog/posts").send({}).expect(401);
    await request(app).post("/api/admin/blog/posts").set(admin).send({}).expect(400);
    await request(app).get("/api/admin/blog/posts?page=0").set(admin).expect(400);
    const category = (await request(app).post("/api/admin/blog/categories").set(admin).send({ name: "Guides", slug: "guides" }).expect(201)).body;
    await request(app).post("/api/admin/blog/categories").set(admin).send({ name: "GUIDES", slug: "another" }).expect(409);
    await request(app).put(`/api/admin/blog/categories/${category.id}`).set(admin).send({ name: "Guides updated", slug: "guides" }).expect(200);
    const input = {
      title: "Real article", slug: "real-article", excerpt: "Introduction", authorName: "Editorial team",
      contentHtml: "<h2>Guide</h2><p>Read the verified project requirements.</p>",
      status: "draft", isActive: true, isFeatured: false, displayOrder: 0,
      categoryId: category.id, bannerMediaId: null, tags: ["Guide", "guide", "Web3"],
    };
    let post = (await request(app).post("/api/admin/blog/posts").set(admin).send(input).expect(201)).body;
    assert.deepEqual([...post.tags].sort(), ["guide", "Web3"].sort());
    await request(app).get("/api/blog/posts/real-article").expect(404);
    assert.equal((await request(app).get("/api/blog/posts").expect(200)).body.total, 0);
    await request(app).put(`/api/admin/blog/posts/${post.id}`).set(admin).send({ ...input, status: "published", expectedVersion: post.version }).expect(400);
    await request(app).post(`/api/admin/blog/posts/${post.id}/media`).set(admin).send({ name: "evil.svg", size: 123, contentType: "image/svg+xml" }).expect(400);
    await request(app).post(`/api/admin/blog/posts/${post.id}/media`).set(admin).send({ name: "large.png", size: 6 * 1024 * 1024, contentType: "image/png" }).expect(400);
    const upload = (await request(app).post(`/api/admin/blog/posts/${post.id}/media`).set(admin).send({ name: "banner.png", size: 123, contentType: "image/png" }).expect(201)).body;
    const media = (await request(app).post(`/api/admin/blog/media/${upload.mediaId}/confirm`).set(admin).expect(200)).body;
    assert.equal(media.width, 1200);
    assert.equal((await request(app).post(`/api/admin/blog/media/${upload.mediaId}/confirm`).set(admin).expect(200)).body.id, media.id);
    await request(app).get(`/api/blog/media/${media.id}`).expect(401);
    const rich = `${input.contentHtml}<figure><img src="${media.url}" alt="Diagram"><figcaption>Diagram caption</figcaption></figure><blockquote>Understand the terms.</blockquote><iframe src="https://player.vimeo.com/video/123"></iframe><script>bad()</script>`;
    let complete = { ...input, contentHtml: rich, bannerMediaId: media.id, seoTitle: "A guide", canonicalUrl: "https://example.org/canonical", bannerAlign: "center", bannerPosition: "top", bannerImagePosition: "bottom", bannerTextColor: "#fafafa", bannerOverlayColor: "#123456", bannerOverlayOpacity: 0.4 };
    post = (await request(app).put(`/api/admin/blog/posts/${post.id}`).set(admin).send({ ...complete, expectedVersion: post.version }).expect(200)).body;
    assert.equal(post.contentHtml.includes("<script"), false);
    assert.match(post.contentHtml, /figcaption/);
    const preview = (await request(app).get(`/api/admin/blog/posts/${post.id}/preview`).set(admin).expect(200)).body.html;
    assert.match(preview, /noindex/);
    assert.match(preview, /Diagram caption/);
    assert.match(preview, /src="https:\/\/storage\.example\.invalid\/read"/);
    assert.doesNotMatch(preview, /src="\/api\/blog\/media\//);
    assert.equal((await database.select().from(blogViews)).length, 0);
    await request(app).delete(`/api/admin/blog/categories/${category.id}`).set(admin).expect(409);
    await request(app).put(`/api/admin/blog/posts/${post.id}`).set(admin).send({ ...complete, expectedVersion: 0 }).expect(409);
    await request(app).put(`/api/admin/blog/posts/${post.id}`).set(admin).send({ ...complete, categoryId: "bad", expectedVersion: post.version }).expect(400);
    post = (await request(app).put(`/api/admin/blog/posts/${post.id}`).set(admin).send({ ...complete, status: "published", expectedVersion: post.version }).expect(200)).body;
    assert.equal((await request(app).get("/api/blog/posts/real-article").expect(200)).body.post.title, input.title);
    await request(app).get("/blog/real-article").set("User-Agent", "Mozilla/5.0 Safari/537.36").expect(200).expect("Content-Type", /html/);
    for (const modifier of ["bot", "privacy", "head"]) {
      const req = modifier === "head" ? request(app).head("/blog/real-article") : request(app).get("/blog/real-article");
      req.set("User-Agent", modifier === "bot" ? "Googlebot" : "Mozilla/5.0 Safari/537.36");
      if (modifier === "privacy") req.set("DNT", "1");
      await req.expect(200);
    }
    assert.equal((await database.select().from(blogViews)).length, 1);
    const recordedVisits = await fixture.pool.query("SELECT event_type FROM community_activities");
    assert.equal(recordedVisits.rows.length, 1, "bots, HEAD and privacy opt-outs must not create public visit activity");
    assert.equal(recordedVisits.rows[0].event_type, "blog_viewed");
    assert.equal((await request(app).get("/api/admin/blog/analytics").set(admin).expect(200)).body.totalViews, 1);
    const document = (await request(app).get("/blog/real-article").expect(200)).text;
    assert.match(document, /property="og:title"/);
    assert.match(document, /application\/ld\+json/);
    assert.match(document, /Diagram caption/);
    assert.match(document, /rel="canonical"/);
    assert.match(document, /href="\/community-voting">E-Voting Airdrops/);
    assert.doesNotMatch(document, /#e-voting-airdrops|Temporary Admin Login|panel=admin/);
    assert.match(document, /src="\/community\?popup=1"/, "public blogs reuse the website popup component");
    assert.match(document, /matchMedia\('\(max-width: 640px\)'\)/);
    await request(app).get("/blog?category=guides&search=Web3&sort=oldest").expect(200);
    assert.equal((await request(app).get("/api/blog/posts?search=Web3").expect(200)).body.total, 1);
    assert.equal((await request(app).get("/api/blog/posts?search=not-present").expect(200)).body.total, 0);
    const another = (await request(app).post("/api/admin/blog/posts").set(admin).send({ ...input, title: "Second", slug: "second" }).expect(201)).body;
    await request(app).put(`/api/admin/blog/posts/${another.id}`).set(admin).send({ ...complete, slug: "second", bannerMediaId: media.id, expectedVersion: another.version }).expect(400);
    await request(app).post("/api/admin/blog/posts").set(admin).send(input).expect(409);
    await request(app).put(`/api/admin/blog/posts/${post.id}`).set(admin).send({ ...complete, status: "scheduled", scheduledAt: "2000-01-01T00:00:00Z", expectedVersion: post.version }).expect(400);
    post = (await request(app).put(`/api/admin/blog/posts/${post.id}`).set(admin).send({ ...complete, status: "scheduled", scheduledAt: new Date(Date.now() + 60_000).toISOString(), expectedVersion: post.version }).expect(200)).body;
    await request(app).get("/blog/real-article").expect(404);
    const future = new Date(Date.now() + 120_000);
    assert.equal(await publishDueBlogs(database, future), 1);
    assert.equal(await publishDueBlogs(database, future), 0);
    post = (await request(app).get(`/api/admin/blog/posts/${post.id}`).set(admin).expect(200)).body;
    assert.equal(post.status, "published");
    await request(app).get("/api/blog/posts/real-article").expect(200);
    post = (await request(app).put(`/api/admin/blog/posts/${post.id}`).set(admin).send({ ...complete, status: "published", isActive: false, expectedVersion: post.version }).expect(200)).body;
    await request(app).get("/api/blog/posts/real-article").expect(404);
    assert.equal((await request(app).get("/api/blog/posts").expect(200)).body.total, 0);
    post = (await request(app).put(`/api/admin/blog/posts/${post.id}`).set(admin).send({ ...complete, status: "published", isFeatured: true, displayOrder: 5, expectedVersion: post.version }).expect(200)).body;
    await request(app).get("/sitemap.xml").expect(200).expect("Content-Type", /xml/);
    assert.match((await request(app).get("/api/blog/sitemap/0").expect(200)).text, /real-article/);
    await request(app).delete(`/api/admin/blog/posts/${post.id}`).set(admin).send({ expectedVersion: 0 }).expect(409);
    await request(app).delete(`/api/admin/blog/posts/${post.id}`).set(admin).send({ expectedVersion: post.version }).expect(200);
    await request(app).get("/api/blog/posts/real-article").expect(404);
    assert.equal((await request(app).get("/api/admin/blog/posts").set(admin).expect(200)).body.total, 1);
    assert.equal((await request(app).get("/api/admin/blog/analytics").set(admin).expect(200)).body.totalViews, 1);
    assert.equal((await request(app).get("/api/blog/sitemap/0").expect(200)).text.includes("real-article"), false);
    await request(app).delete(`/api/admin/blog/posts/${another.id}`).set(admin).send({ expectedVersion: another.version }).expect(200);
    await request(app).delete(`/api/admin/blog/categories/${category.id}`).set(admin).expect(200);
    assert.equal((await database.select().from(blogPosts).where(eq(blogPosts.id, post.id)))[0]!.categoryId, null);
    const orderedCategory = (await request(app).post("/api/admin/blog/categories").set(admin).send({ name: "Updates", slug: "updates" }).expect(201)).body;
    const orderedIds: string[] = [];
    for (let i = 0; i < 11; i++) {
      const draft = (await request(app).post("/api/admin/blog/posts").set(admin).send({ ...input, slug: `ordered-${i}`, title: `Ordered ${i}`, categoryId: orderedCategory.id }).expect(201)).body;
      const pending = (await request(app).post(`/api/admin/blog/posts/${draft.id}/media`).set(admin).send({ name: "banner.webp", contentType: "image/webp", size: 123 }).expect(201)).body;
      const confirmed = (await request(app).post(`/api/admin/blog/media/${pending.mediaId}/confirm`).set(admin).expect(200)).body;
      await request(app).put(`/api/admin/blog/posts/${draft.id}`).set(admin).send({
        ...input, slug: draft.slug, title: draft.title, categoryId: orderedCategory.id, bannerMediaId: confirmed.id,
        status: "published", isFeatured: i === 1, displayOrder: 10 - i, expectedVersion: draft.version,
      }).expect(200);
      orderedIds.push(draft.id);
      await database.update(blogPosts).set({ publishedAt: new Date(Date.UTC(2020, 0, i + 1)) }).where(eq(blogPosts.id, draft.id));
    }
    const ordered = (await request(app).get("/api/blog/posts?category=updates").expect(200)).body;
    assert.equal(ordered.total, 11);
    assert.equal(ordered.items.length, 9);
    assert.equal(ordered.items[0].id, orderedIds[1], "Featured priority precedes manual sequence");
    assert.equal(ordered.items[1].id, orderedIds[10], "Manual sequence precedes publication date");
    assert.equal(ordered.featured[0].id, orderedIds[1]);
    assert.equal(ordered.latest[0].id, orderedIds[10]);
    assert.equal((await request(app).get("/api/blog/posts?page=2").expect(200)).body.items.length, 2);
    assert.equal((await request(app).get("/api/blog/posts?sort=oldest").expect(200)).body.items[0].id, orderedIds[0]);
    assert.equal((await request(app).get("/api/blog/posts?sort=latest").expect(200)).body.items[0].id, orderedIds[10]);
    assert.equal((await request(app).get("/api/blog/posts?search=%25_%25").expect(200)).body.total, 0);
    const middle = (await request(app).get("/api/blog/posts/ordered-5").expect(200)).body;
    assert.equal(middle.previous.id, orderedIds[4]);
    assert.equal(middle.next.id, orderedIds[6]);
    assert.equal(middle.related.length, 3);
  } finally {
    await fixture.pool.end();
    await pool.query(`DROP SCHEMA "${namespace}" CASCADE`);
  }
});
