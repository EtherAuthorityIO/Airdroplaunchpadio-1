import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { createProjectAssetReadUrl, createProjectAssetUpload, deleteProjectAsset } from "../src/lib/project-asset-storage";
import { confirmPushImage } from "../src/lib/browser-push-storage";
import { pushAssetScope } from "../src/lib/browser-push-service";
import { HttpError } from "../src/middlewares/errors";

test("real push media upload is validated, copied immutably, readable and cleaned", { skip: process.env.RUN_PUSH_STORAGE_CHECK !== "1" }, async () => {
  const notificationId = randomUUID(), scope = pushAssetScope(notificationId), paths = new Set<string>();
  let stage = "prepare";
  try {
    const png = await sharp({ create: { width: 8, height: 8, channels: 4, background: "#367069" } }).png().toBuffer();
    stage = "signed upload";
    const upload = await createProjectAssetUpload(scope); paths.add(upload.objectPath);
    const put = await fetch(upload.uploadURL, { method: "PUT", headers: { "Content-Type": "image/png" }, body: new Uint8Array(png), signal: AbortSignal.timeout(20_000) });
    assert.equal(put.ok, true, "signed upload failed");
    stage = "image validation";
    const confirmed = await confirmPushImage({
      id: randomUUID(), notificationId, objectPath: upload.objectPath, temporaryObjectPath: null, contentType: null,
      size: null, width: null, height: null, confirmedAt: null, createdAt: new Date(),
    });
    paths.add(confirmed.objectPath);
    assert.equal(confirmed.objectPath === upload.objectPath, false, "the original client upload URL must not overwrite verified content");
    assert.equal(confirmed.contentType, "image/webp"); assert.equal(confirmed.width, 8);
    stage = "verified read";
    const read = await fetch(await createProjectAssetReadUrl(confirmed.objectPath, scope), { signal: AbortSignal.timeout(20_000) });
    assert.equal(read.ok, true, "verified object read failed");
    assert.equal((await sharp(Buffer.from(await read.arrayBuffer())).metadata()).format, "webp");
  } catch (error) {
    // Do not print capability-bearing signed URLs, SDK credentials or fetch causes.
    throw new Error(`Real browser push storage check failed at ${stage}${error instanceof HttpError ? ` (${error.code}, HTTP ${error.status})` : ""}.`);
  } finally {
    const removed = await Promise.allSettled([...paths].map((path) => deleteProjectAsset(path, scope)));
    assert.equal(removed.every((r) => r.status === "fulfilled"), true, "temporary push storage test assets must be removed");
  }
});
