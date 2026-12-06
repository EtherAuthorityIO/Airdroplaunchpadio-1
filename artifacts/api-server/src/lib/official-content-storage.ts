import sharp from "sharp";
import {
  createProjectAssetReadUrl,
  createProjectAssetUpload,
  deleteProjectAsset,
  isValidProjectImage,
} from "./project-asset-storage";
import { readBlogImageBytes } from "./blog-storage";
import { HttpError } from "../middlewares/errors";

const SCOPE = "official-social-accounts";
const MAX_BYTES = 5 * 1024 * 1024;

/** Decode and re-encode an uploaded logo to a new immutable WebP object. */
export async function confirmOfficialSocialIcon(objectPath: string): Promise<string> {
  if (!await isValidProjectImage(objectPath, SCOPE)) {
    throw new HttpError(400, "INVALID_OFFICIAL_ICON", "Upload a PNG, JPEG, or WebP icon no larger than 5 MB.");
  }
  let bytes: Buffer;
  try {
    const signedUrl = await createProjectAssetReadUrl(objectPath, SCOPE);
    bytes = await readBlogImageBytes(await fetch(signedUrl, { signal: AbortSignal.timeout(20_000) }));
  } catch {
    throw new HttpError(400, "OFFICIAL_ICON_UNREADABLE", "The uploaded icon could not be read. Upload it again and retry.");
  }
  let optimized: Buffer;
  try {
    const metadata = await sharp(bytes, { limitInputPixels: 40_000_000 }).metadata();
    if (!["png", "jpeg", "webp"].includes(metadata.format ?? "") || (metadata.pages ?? 1) > 1) throw new Error("unsupported image");
    optimized = await sharp(bytes, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: 512, height: 512, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 86 })
      .toBuffer();
  } catch {
    throw new HttpError(400, "INVALID_OFFICIAL_ICON", "Upload a valid still PNG, JPEG, or WebP image up to 40 megapixels.");
  }
  if (!optimized.length || optimized.length > MAX_BYTES) {
    throw new HttpError(400, "INVALID_OFFICIAL_ICON", "The optimized icon exceeds 5 MB. Reduce its dimensions and retry.");
  }
  const permanent = await createProjectAssetUpload(SCOPE);
  let stored: Response;
  try {
    stored = await fetch(permanent.uploadURL, {
      method: "PUT",
      headers: { "Content-Type": "image/webp" },
      body: new Uint8Array(optimized),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new HttpError(503, "OFFICIAL_ICON_SAVE_FAILED", "The verified icon could not be stored. Please retry.");
  }
  if (!stored.ok) throw new HttpError(503, "OFFICIAL_ICON_SAVE_FAILED", "The verified icon could not be stored. Please retry.");
  await deleteProjectAsset(objectPath, SCOPE).catch(() => undefined);
  return permanent.objectPath;
}
