import sharp, { type OutputInfo } from "sharp";
import { db, blogMedia } from "@workspace/db";
import { and, eq, isNotNull } from "drizzle-orm";
import { createProjectAssetReadUrl, createProjectAssetUpload, isValidProjectImage, deleteProjectAsset } from "./project-asset-storage";
import { HttpError } from "../middlewares/errors";
import { logger } from "./logger";

const MAX_BYTES = 5 * 1024 * 1024;
export const blogAssetScope = (postId: string) => `blog-${postId}`;
export async function readBlogImageBytes(response: Response): Promise<Buffer> {
  if (!response.ok || !response.body) throw new HttpError(503, "BLOG_MEDIA_UNAVAILABLE", "The uploaded image could not be read. Please retry.");
  if (Number(response.headers.get("content-length")) > MAX_BYTES) throw new HttpError(400, "BLOG_IMAGE_TOO_LARGE", "Blog images must be 5 MB or smaller.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > MAX_BYTES) throw new HttpError(400, "BLOG_IMAGE_TOO_LARGE", "Blog images must be 5 MB or smaller.");
      chunks.push(chunk.value);
    }
  } finally { await reader.cancel().catch(() => undefined); }
  return Buffer.concat(chunks);
}
export async function confirmBlogImage(media: typeof blogMedia.$inferSelect) {
  const scope = blogAssetScope(media.postId);
  if (!(await isValidProjectImage(media.objectPath, scope))) throw new HttpError(400, "BLOG_IMAGE_INVALID", "Upload a valid PNG, JPG or WebP image of 5 MB or smaller, then retry.");
  const source = await createProjectAssetReadUrl(media.objectPath, scope);
  const buffer = await readBlogImageBytes(await fetch(source, { signal: AbortSignal.timeout(20_000) }));
  let optimized: { data: Buffer; info: OutputInfo };
  try {
    const metadata = await sharp(buffer, { limitInputPixels: 40_000_000 }).metadata();
    if (!["png", "jpeg", "webp"].includes(metadata.format ?? "") || (metadata.pages ?? 1) > 1) throw new Error("Unsupported image");
    optimized = await sharp(buffer, { limitInputPixels: 40_000_000 }).rotate().webp({ quality: 85 }).toBuffer({ resolveWithObject: true });
  } catch { throw new HttpError(400, "BLOG_IMAGE_INVALID", "This file is not a supported still image. Use PNG, JPG or WebP, up to 40 megapixels."); }
  if (optimized.data.byteLength > MAX_BYTES) throw new HttpError(400, "BLOG_IMAGE_TOO_LARGE", "The optimized image exceeds 5 MB. Reduce its dimensions and try again.");
  // The browser never receives this PUT URL: a validated image cannot be
  // overwritten through its original still-unexpired upload URL.
  const immutable = await createProjectAssetUpload(scope);
  const uploaded = await fetch(immutable.uploadURL, {
    method: "PUT", headers: { "Content-Type": "image/webp" }, body: new Uint8Array(optimized.data),
    signal: AbortSignal.timeout(20_000),
  });
  if (!uploaded.ok) throw new HttpError(503, "BLOG_MEDIA_UNAVAILABLE", "The verified image could not be saved. Please retry.");
  return {
    objectPath: immutable.objectPath, width: optimized.info.width, height: optimized.info.height,
    contentType: "image/webp", size: optimized.data.byteLength, confirmedAt: new Date(),
  };
}
export const blogStorage = {
  upload: (postId: string) => createProjectAssetUpload(blogAssetScope(postId)),
  read: (path: string, postId: string) => createProjectAssetReadUrl(path, blogAssetScope(postId)),
  confirm: confirmBlogImage,
};

/** Durable retries remove original presigned uploads after their verified copy is committed. */
export async function cleanupBlogUploads(database: typeof db = db): Promise<void> {
  const pending = await database.select().from(blogMedia).where(and(isNotNull(blogMedia.confirmedAt), isNotNull(blogMedia.temporaryObjectPath))).limit(20);
  for (const media of pending) {
    try {
      await deleteProjectAsset(media.temporaryObjectPath!, blogAssetScope(media.postId));
      await database.update(blogMedia).set({ temporaryObjectPath: null }).where(and(eq(blogMedia.id, media.id), eq(blogMedia.temporaryObjectPath, media.temporaryObjectPath!)));
    } catch {
      logger.warn({ mediaId: media.id }, "Unused blog upload cleanup failed; the next cycle will retry");
    }
  }
}
