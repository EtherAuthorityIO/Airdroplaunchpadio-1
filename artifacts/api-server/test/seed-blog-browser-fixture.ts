/** Real backend/storage fixture setup, not a replacement for browser file selection. */
import { readFile } from "node:fs/promises";
import { eq, sql } from "drizzle-orm";
import { db, pool, appUsers, blogPosts, blogCategories, blogMedia } from "@workspace/db";
import { blogStorage } from "../src/lib/blog-storage";
import { saveBlog } from "../src/lib/blog-service";

async function seed() {
  if (process.env.APP_ENV === "production" || process.env.NODE_ENV === "production") throw new Error("Development only");
  const installation = await db.execute(sql`SELECT environment FROM foundation_installation LIMIT 1`);
  if (installation.rows[0]?.environment !== "development") throw new Error("Wrong installation");
  const m = JSON.parse(await readFile(process.argv[2], "utf8")) as { userId: string; prefix: string; emailPrefix: string };
  if (!/^Blog Browser Test [a-zA-Z0-9_-]{6,}$/.test(m.prefix) || !/^blogtest-[a-zA-Z0-9_-]{6,}$/.test(m.emailPrefix)) throw new Error("Invalid fixture manifest");
  const existing = await db.select().from(appUsers).where(eq(appUsers.clerkUserId, m.userId));
  if (existing.length || (await db.select().from(blogPosts).where(eq(blogPosts.authorId, m.userId))).length) throw new Error("Fixture already exists; stopped");
  const email = `${m.emailPrefix}@example.com`.toLowerCase();
  await db.insert(appUsers).values({ clerkUserId: m.userId, email, normalizedEmail: email, role: "admin", countryCode: "IN", countryName: "India", emailVerifiedAt: new Date() });
  const suffix = m.emailPrefix.slice("blogtest-".length).toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const [category] = await db.insert(blogCategories).values({ name: `${m.prefix} Guides`, slug: `browser-guides-${suffix}` }).returning();
  const input = {
    title: `${m.prefix} Article`, slug: `browser-article-${suffix}`, authorName: "Browser verification",
    excerpt: "Temporary isolated verification of the real publishing system.", categoryId: category.id,
    contentHtml: "<h2>Backend-verified test fixture</h2><p>This isolated draft will be removed after verification.</p>",
    status: "draft" as const, isActive: true, isFeatured: false, displayOrder: 7, tags: [], bannerMediaId: null,
  };
  const post = await saveBlog(db, input, m.userId);
  const bytes = await readFile("/home/runner/workspace/artifacts/airdroplaunchpad/public/brand/logo-full-colour.png");
  const slot = await blogStorage.upload(post.id);
  const [asset] = await db.insert(blogMedia).values({
    postId: post.id, uploadedBy: m.userId, objectPath: slot.objectPath, name: "browser-verification.png", contentType: "image/png", size: bytes.byteLength,
  }).returning();
  const put = await fetch(slot.uploadURL, { method: "PUT", headers: { "Content-Type": "image/png" }, body: Uint8Array.from(bytes) });
  if (!put.ok) throw new Error("Fixture storage upload failed");
  const verified = await blogStorage.confirm(asset);
  await db.update(blogMedia).set({ ...verified, temporaryObjectPath: asset.objectPath }).where(eq(blogMedia.id, asset.id));
  await saveBlog(db, {
    ...input, expectedVersion: post.version, bannerMediaId: asset.id,
    bannerTitle: "Publishing verification", bannerSubtitle: "Temporary test, removed afterward", seoTitle: `${m.prefix} SEO`, metaDescription: "Temporary verified article for checking publication and privacy.",
    contentHtml: `<h2>Readable heading</h2><p><strong>Real saved content</strong> for the publishing journey.</p><figure><img src="/api/blog/media/${asset.id}" alt="Brand test image"><figcaption>Verified image caption</figcaption></figure><table><tbody><tr><th>One</th><th>Two</th><th>Three</th></tr><tr><td>Cell one</td><td>Cell two</td><td>Cell three</td></tr></tbody></table><iframe src="https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ" title="Supported video" allowfullscreen></iframe>`,
  }, m.userId, post.id);
  console.log("Created only the manifested draft, verified stored image and temporary local test role; no production content changed.");
}
seed().then(async () => { await pool.end(); }, async () => { console.error("Fixture setup stopped; run the guarded cleanup helper with the retained manifest."); await pool.end(); process.exitCode = 1; });
