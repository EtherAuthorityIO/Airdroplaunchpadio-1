/**
 * Removes ONLY the isolated browser tester's own resources. The manifest is
 * written before granting its temporary development-only role, so an
 * interrupted browser run can still be cleaned up by the parent.
 */
import { readFile } from "node:fs/promises";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, pool, appUsers, blogPosts, blogMedia, blogCategories, blogTags, blogPostTags, blogViews, blogPublicationEvents, adminActivity } from "@workspace/db";
import { blogAssetScope } from "../src/lib/blog-storage";
import { deleteProjectAsset } from "../src/lib/project-asset-storage";

async function cleanup(manifestPath: string) {
  if (process.env.APP_ENV === "production" || process.env.NODE_ENV === "production") throw new Error("Development-only cleanup refused");
  const installation = await db.execute(sql`SELECT environment FROM foundation_installation LIMIT 1`);
  if (installation.rows[0]?.environment !== "development") throw new Error("Not a development installation");
  const m = JSON.parse(await readFile(manifestPath, "utf8")) as { userId: string; prefix: string; emailPrefix: string };
  if (!/^Blog Browser Test [a-zA-Z0-9_-]{6,}$/.test(m.prefix) || !/^blogtest-[a-zA-Z0-9_-]{6,}$/.test(m.emailPrefix) || !m.userId) throw new Error("Invalid test manifest");
  const [user] = await db.select().from(appUsers).where(eq(appUsers.clerkUserId, m.userId));
  if (user && user.email?.toLowerCase() !== `${m.emailPrefix}@example.com`.toLowerCase()) throw new Error("Test account guard failed");
  const posts = await db.select().from(blogPosts).where(eq(blogPosts.authorId, m.userId));
  if (posts.some(p => !p.title.startsWith(m.prefix))) throw new Error("Unexpected post found; cleanup stopped");
  const ids = posts.map(p => p.id);
  const categories = await db.select().from(blogCategories).where(sql`${blogCategories.name} LIKE ${`${m.prefix}%`}`);
  const categoryIds = categories.map(c => c.id);
  // Remove public visibility and revoke the tester's local role first.
  if (ids.length) await db.update(blogPosts).set({ status: "unpublished", isActive: false, deletedAt: new Date() }).where(inArray(blogPosts.id, ids));
  if (user) await db.update(appUsers).set({ role: "user", projectDeskAccess: false }).where(eq(appUsers.clerkUserId, m.userId));
  const media = ids.length ? await db.select().from(blogMedia).where(inArray(blogMedia.postId, ids)) : [];
  for (const asset of media) {
    for (const path of new Set([asset.objectPath, asset.temporaryObjectPath].filter((p): p is string => Boolean(p)))) {
      await deleteProjectAsset(path, blogAssetScope(asset.postId));
    }
  }
  await db.transaction(async tx => {
    if (ids.length) {
      await tx.update(blogPosts).set({ bannerMediaId: null, socialMediaId: null }).where(inArray(blogPosts.id, ids));
      await tx.delete(blogPostTags).where(inArray(blogPostTags.postId, ids));
      await tx.delete(blogViews).where(inArray(blogViews.postId, ids));
      await tx.delete(blogPublicationEvents).where(inArray(blogPublicationEvents.postId, ids));
      await tx.delete(blogMedia).where(inArray(blogMedia.postId, ids));
      await tx.delete(blogPosts).where(inArray(blogPosts.id, ids));
    }
    if (categoryIds.length) {
      const used = await tx.select({ id: blogPosts.id }).from(blogPosts).where(inArray(blogPosts.categoryId, categoryIds));
      if (used.length) throw new Error("A non-test post uses the test category");
      await tx.delete(blogCategories).where(inArray(blogCategories.id, categoryIds));
    }
    await tx.delete(blogTags).where(and(
      sql`${blogTags.name} LIKE ${`${m.prefix}%`}`,
      sql`NOT EXISTS (SELECT 1 FROM ${blogPostTags} WHERE ${blogPostTags.tagId}=${blogTags.id})`,
    ));
    await tx.delete(adminActivity).where(eq(adminActivity.actorUserId, m.userId));
    if (user) await tx.delete(appUsers).where(eq(appUsers.clerkUserId, m.userId));
  });
}
const manifestPath = process.argv[2];
if (!manifestPath) throw new Error("Pass the exact browser-fixture manifest path");
cleanup(manifestPath).then(
  async () => { process.stdout.write("Identified blog browser fixtures removed; real accounts and articles were not changed.\n"); await pool.end(); },
  async () => { process.stderr.write("Guarded test cleanup did not complete. The manifest was retained for an explicit retry.\n"); await pool.end(); process.exitCode = 1; },
);
