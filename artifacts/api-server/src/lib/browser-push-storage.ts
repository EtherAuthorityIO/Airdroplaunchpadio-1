import sharp from "sharp";
import { and, eq, isNotNull } from "drizzle-orm";
import { browserPushMedia as media, db } from "@workspace/db";
import { createProjectAssetReadUrl, createProjectAssetUpload, deleteProjectAsset, isValidProjectImage } from "./project-asset-storage";
import { readBlogImageBytes } from "./blog-storage";
import { pushAssetScope, type PushDatabase } from "./browser-push-service";
import { HttpError } from "../middlewares/errors";

export async function confirmPushImage(row: typeof media.$inferSelect) {
  const scope = pushAssetScope(row.notificationId);
  if (!(await isValidProjectImage(row.objectPath, scope))) throw new HttpError(400, "PUSH_IMAGE_INVALID", "Upload a PNG, JPG or WebP image of 5 MB or smaller.");
  let bytes: Buffer;
  try { bytes = await readBlogImageBytes(await fetch(await createProjectAssetReadUrl(row.objectPath, scope), { signal: AbortSignal.timeout(20_000) })); }
  catch { throw new HttpError(400, "PUSH_IMAGE_UNREADABLE", "The notification image could not be read or exceeds 5 MB. Upload again."); }
  let output: Buffer;
  try {
    const metadata = await sharp(bytes, { limitInputPixels: 40_000_000 }).metadata();
    if (!["png", "jpeg", "webp"].includes(metadata.format ?? "") || (metadata.pages ?? 1) > 1) throw new Error("Unsupported");
    output = await sharp(bytes, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
  } catch { throw new HttpError(400, "PUSH_IMAGE_INVALID", "Use a still PNG, JPG or WebP image of up to 40 megapixels."); }
  const image = await sharp(output).metadata();
  const immutable = await createProjectAssetUpload(scope);
  const saved = await fetch(immutable.uploadURL, { method: "PUT", headers: { "Content-Type": "image/webp" }, body: new Uint8Array(output), signal: AbortSignal.timeout(20_000) });
  if (!saved.ok) throw new HttpError(503, "PUSH_IMAGE_SAVE_FAILED", "The verified image could not be stored. Retry the upload.");
  return { objectPath: immutable.objectPath, temporaryObjectPath: row.objectPath, width: image.width!, height: image.height!, size: output.length, contentType: "image/webp", confirmedAt: new Date() };
}
export async function cleanupPushUploads(database: PushDatabase = db) {
  const rows = await database.select().from(media).where(and(isNotNull(media.confirmedAt), isNotNull(media.temporaryObjectPath))).limit(20);
  for (const row of rows) {
    try {
      await deleteProjectAsset(row.temporaryObjectPath!, pushAssetScope(row.notificationId));
      await database.update(media).set({ temporaryObjectPath: null }).where(and(eq(media.id, row.id), eq(media.temporaryObjectPath, row.temporaryObjectPath!)));
    } catch { /* Durable row remains for the next cleanup cycle; never log signed URLs. */ }
  }
}
