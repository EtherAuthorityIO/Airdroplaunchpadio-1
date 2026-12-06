import sharp from "sharp";
import {
  createProjectAssetReadUrl,
  createProjectAssetUpload,
  deleteProjectAsset,
  isValidProjectImage,
} from "./project-asset-storage";
import { HttpError } from "../middlewares/errors";

export const SAFETY_GUIDE_ASSET_SCOPE = "safety-guide";
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

async function readImage(url: string): Promise<Buffer> {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok || !response.body) {
    throw new HttpError(503, "SAFETY_IMAGE_UNAVAILABLE", "The uploaded guide image could not be read. Upload it again and retry.");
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
        throw new HttpError(400, "SAFETY_IMAGE_TOO_LARGE", "Guide images and icons must be 5 MB or smaller.");
      }
      chunks.push(item.value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(chunks);
}

/** Re-encodes Admin uploads as immutable WebP objects before they enter guide revisions. */
export async function confirmSafetyGuideMedia(objectPath: string, kind: "icon" | "image"): Promise<string> {
  if (!await isValidProjectImage(objectPath, SAFETY_GUIDE_ASSET_SCOPE)) {
    throw new HttpError(400, "INVALID_SAFETY_IMAGE", "Upload a valid PNG, JPG or WebP image no larger than 5 MB.");
  }
  const sourceUrl = await createProjectAssetReadUrl(objectPath, SAFETY_GUIDE_ASSET_SCOPE);
  const source = await readImage(sourceUrl);
  let optimized: Buffer;
  try {
    const metadata = await sharp(source, { limitInputPixels: 40_000_000 }).metadata();
    if (!["png", "jpeg", "webp"].includes(metadata.format ?? "") || (metadata.pages ?? 1) > 1) {
      throw new Error("Unsupported image.");
    }
    optimized = await sharp(source, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize({
        width: kind === "icon" ? 320 : 1600,
        height: kind === "icon" ? 320 : 1200,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 84 })
      .toBuffer();
  } catch {
    throw new HttpError(400, "INVALID_SAFETY_IMAGE", "This is not a supported still image. Use PNG, JPG or WebP up to 40 megapixels.");
  }
  if (!optimized.length || optimized.length > MAX_IMAGE_BYTES) {
    throw new HttpError(400, "SAFETY_IMAGE_TOO_LARGE", "The optimized guide image exceeds 5 MB. Reduce its dimensions and try again.");
  }
  const saved = await createProjectAssetUpload(SAFETY_GUIDE_ASSET_SCOPE);
  let response: Response;
  try {
    response = await fetch(saved.uploadURL, {
      method: "PUT",
      headers: { "Content-Type": "image/webp" },
      body: new Uint8Array(optimized),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new HttpError(503, "SAFETY_IMAGE_SAVE_FAILED", "The verified guide image could not be saved. Please retry.");
  }
  if (!response.ok) {
    throw new HttpError(503, "SAFETY_IMAGE_SAVE_FAILED", "The verified guide image could not be saved. Please retry.");
  }
  await deleteProjectAsset(objectPath, SAFETY_GUIDE_ASSET_SCOPE).catch(() => undefined);
  return saved.objectPath;
}

export function requestSafetyGuideMediaUpload() {
  return createProjectAssetUpload(SAFETY_GUIDE_ASSET_SCOPE);
}

