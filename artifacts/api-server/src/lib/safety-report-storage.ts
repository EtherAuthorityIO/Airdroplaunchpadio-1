import { createHash } from "node:crypto";
import sharp from "sharp";
import {
  createProjectAssetReadUrl,
  createProjectAssetUpload,
  deleteProjectAsset,
  isValidProjectImage,
} from "./project-asset-storage";
import { and, eq, isNotNull, isNull, lt, ne } from "drizzle-orm";
import { db, safetyReportUploads } from "@workspace/db";
import { HttpError } from "../middlewares/errors";
import { logger } from "./logger";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export function safetyReportAssetScope(userId: string): string {
  const owner = createHash("sha256").update(userId).digest("hex").slice(0, 24);
  return `safety-report-${owner}`;
}

async function imageBytes(url: string): Promise<Buffer> {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok || !response.body) {
    throw new HttpError(503, "SAFETY_EVIDENCE_UNAVAILABLE", "The selected evidence could not be read. Upload it again and retry.");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      length += item.value.byteLength;
      if (length > MAX_IMAGE_BYTES) {
        throw new HttpError(400, "SAFETY_EVIDENCE_TOO_LARGE", "Evidence images must be 5 MB or smaller.");
      }
      chunks.push(item.value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(chunks);
}

/** Validates file bytes and removes metadata before making a private immutable evidence copy. */
export async function confirmSafetyReportEvidence(objectPath: string, userId: string): Promise<{ objectPath: string; size: number }> {
  const scope = safetyReportAssetScope(userId);
  if (!await isValidProjectImage(objectPath, scope)) {
    throw new HttpError(400, "INVALID_SAFETY_EVIDENCE", "Upload a valid PNG, JPG or WebP screenshot no larger than 5 MB.");
  }
  const source = await imageBytes(await createProjectAssetReadUrl(objectPath, scope));
  let optimized: Buffer;
  try {
    const metadata = await sharp(source, { limitInputPixels: 40_000_000 }).metadata();
    if (!["png", "jpeg", "webp"].includes(metadata.format ?? "") || (metadata.pages ?? 1) > 1) {
      throw new Error("Unsupported image.");
    }
    optimized = await sharp(source, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: 1800, height: 1400, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer();
  } catch {
    throw new HttpError(400, "INVALID_SAFETY_EVIDENCE", "This file is not a supported still screenshot. Use PNG, JPG or WebP up to 40 megapixels.");
  }
  if (!optimized.length || optimized.length > MAX_IMAGE_BYTES) {
    throw new HttpError(400, "SAFETY_EVIDENCE_TOO_LARGE", "The verified screenshot exceeds 5 MB. Reduce its dimensions and retry.");
  }
  const stored = await createProjectAssetUpload(scope);
  let response: Response;
  try {
    response = await fetch(stored.uploadURL, {
      method: "PUT",
      headers: { "Content-Type": "image/webp" },
      body: new Uint8Array(optimized),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new HttpError(503, "SAFETY_EVIDENCE_SAVE_FAILED", "The verified screenshot could not be stored. Please retry.");
  }
  if (!response.ok) {
    throw new HttpError(503, "SAFETY_EVIDENCE_SAVE_FAILED", "The verified screenshot could not be stored. Please retry.");
  }
  return { objectPath: stored.objectPath, size: optimized.length };
}

export function deleteSafetyReportAsset(objectPath: string, userId: string): Promise<void> {
  return deleteProjectAsset(objectPath, safetyReportAssetScope(userId));
}

/** Remove expired unsubmitted evidence and retry removal of staged originals. */
export async function cleanupSafetyReportUploads(database: typeof db = db): Promise<void> {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const expired = await database.select().from(safetyReportUploads)
    .where(and(isNull(safetyReportUploads.reportId), lt(safetyReportUploads.createdAt, cutoff)))
    .limit(20);
  for (const upload of expired) {
    try {
      await deleteSafetyReportAsset(upload.objectPath, upload.reporterUserId);
      await database.delete(safetyReportUploads).where(and(
        eq(safetyReportUploads.id, upload.id),
        isNull(safetyReportUploads.reportId),
      ));
    } catch {
      logger.warn({ uploadId: upload.id }, "Expired safety-report upload cleanup failed; the next cycle will retry");
    }
  }

  const attached = await database.select().from(safetyReportUploads).where(and(
    isNotNull(safetyReportUploads.finalObjectPath),
    ne(safetyReportUploads.objectPath, safetyReportUploads.finalObjectPath),
  )).limit(20);
  for (const upload of attached) {
    try {
      await deleteSafetyReportAsset(upload.objectPath, upload.reporterUserId);
      await database.update(safetyReportUploads).set({ objectPath: upload.finalObjectPath! })
        .where(and(eq(safetyReportUploads.id, upload.id), eq(safetyReportUploads.objectPath, upload.objectPath)));
    } catch {
      logger.warn({ uploadId: upload.id }, "Staged safety-report evidence cleanup failed; the next cycle will retry");
    }
  }
}

export function startSafetyReportStorageCleanup(): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await cleanupSafetyReportUploads();
    } catch (error) {
      logger.error({ err: error }, "Safety-report storage cleanup failed; the next cycle will retry");
    } finally {
      running = false;
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), 10 * 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
