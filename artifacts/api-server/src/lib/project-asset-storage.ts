import { randomUUID } from "node:crypto";
import { HttpError } from "../middlewares/errors";

const SIDECAR_ENDPOINT = "http://127.0.0.1:1106";
const VALID_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_PROJECT_IMAGE_BYTES = 5 * 1024 * 1024;

export function isValidProjectImageMetadata(contentType: string | null | undefined, size: number): boolean {
  return VALID_IMAGE_TYPES.has(contentType?.split(";")[0]?.trim().toLowerCase() ?? "")
    && Number.isFinite(size)
    && size > 0
    && size <= MAX_PROJECT_IMAGE_BYTES;
}

function parseObjectPath(fullPath: string): { bucketName: string; objectName: string } {
  const normalized = fullPath.startsWith("/") ? fullPath : `/${fullPath}`;
  const parts = normalized.split("/");
  if (parts.length < 3 || !parts[1] || !parts.slice(2).join("/")) {
    throw new HttpError(503, "OBJECT_STORAGE_UNAVAILABLE", "Project image storage is unavailable.");
  }
  return { bucketName: parts[1], objectName: parts.slice(2).join("/") };
}

async function signObjectUrl(
  bucketName: string,
  objectName: string,
  method: "GET" | "PUT" | "HEAD" | "DELETE",
  ttlSeconds: number,
): Promise<string> {
  const response = await fetch(`${SIDECAR_ENDPOINT}/object-storage/signed-object-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bucket_name: bucketName,
      object_name: objectName,
      method,
      expires_at: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new HttpError(503, "OBJECT_STORAGE_UNAVAILABLE", "Project image storage is unavailable.");
  }
  const body = await response.json() as { signed_url?: unknown };
  if (typeof body.signed_url !== "string" || !body.signed_url.startsWith("https://")) {
    throw new HttpError(503, "OBJECT_STORAGE_UNAVAILABLE", "Project image storage is unavailable.");
  }
  return body.signed_url;
}

function objectNameFromPath(objectPath: string, projectId: string): string {
  const prefix = `/objects/projects/${projectId}/`;
  if (!objectPath.startsWith(prefix)) {
    throw new HttpError(404, "PROJECT_ASSET_NOT_FOUND", "Project image not found.");
  }
  const objectId = objectPath.slice("/objects/".length);
  const privateDirectory = process.env.PRIVATE_OBJECT_DIR;
  if (!privateDirectory) {
    throw new HttpError(503, "OBJECT_STORAGE_UNAVAILABLE", "Project image storage is unavailable.");
  }
  const { bucketName, objectName } = parseObjectPath(
    `${privateDirectory.replace(/\/$/, "")}/${objectId}`,
  );
  return `${bucketName}/${objectName}`;
}

export async function createProjectAssetUpload(projectId: string) {
  const privateDirectory = process.env.PRIVATE_OBJECT_DIR;
  if (!privateDirectory) {
    throw new HttpError(503, "OBJECT_STORAGE_UNAVAILABLE", "Project image storage is unavailable.");
  }
  const objectId = `projects/${projectId}/${randomUUID()}`;
  const { bucketName, objectName } = parseObjectPath(
    `${privateDirectory.replace(/\/$/, "")}/${objectId}`,
  );
  return {
    uploadURL: await signObjectUrl(bucketName, objectName, "PUT", 900),
    objectPath: `/objects/${objectId}`,
  };
}

export async function createProjectAssetReadUrl(objectPath: string, projectId: string): Promise<string> {
  const fullObjectName = objectNameFromPath(objectPath, projectId);
  const [bucketName, ...objectParts] = fullObjectName.split("/");
  return signObjectUrl(bucketName, objectParts.join("/"), "GET", 300);
}

/** Scoped deletion for temporary/orphaned uploads; never accepts arbitrary bucket paths. */
export async function deleteProjectAsset(objectPath: string, projectId: string): Promise<void> {
  const [bucketName, ...objectParts] = objectNameFromPath(objectPath, projectId).split("/");
  const url = await signObjectUrl(bucketName, objectParts.join("/"), "DELETE", 60);
  const response = await fetch(url, { method: "DELETE", signal: AbortSignal.timeout(15_000) });
  if (!response.ok && response.status !== 404) {
    throw new HttpError(503, "OBJECT_STORAGE_UNAVAILABLE", "The unused image could not be removed. Please retry.");
  }
}

export async function isValidProjectImage(objectPath: string | null, projectId: string): Promise<boolean> {
  if (!objectPath) return false;
  const fullObjectName = objectNameFromPath(objectPath, projectId);
  const [bucketName, ...objectParts] = fullObjectName.split("/");
  const signedUrl = await signObjectUrl(bucketName, objectParts.join("/"), "HEAD", 60);
  let response: Response;
  try {
    response = await fetch(signedUrl, {
      method: "HEAD",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new HttpError(503, "OBJECT_STORAGE_UNAVAILABLE", "Project image storage could not be verified.");
  }
  if (response.status === 404) return false;
  if (!response.ok) {
    throw new HttpError(503, "OBJECT_STORAGE_UNAVAILABLE", "Project image storage could not be verified.");
  }
  const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  const size = Number(
    response.headers.get("content-length")
      ?? response.headers.get("x-goog-stored-content-length"),
  );
  return isValidProjectImageMetadata(contentType, size);
}
