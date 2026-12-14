import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes, randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import pino from "pino";
import pinoHttp from "pino-http";
import request from "supertest";
import * as webpush from "web-push";
import type { ExpressRequestWithAuth } from "@clerk/express";
import { eq } from "drizzle-orm";
import { createDatabase, pool, appUsers, browserPushSettings as settings, browserPushSubscriptions as subscriptions, browserPushNotifications as notifications, browserPushDeliveries as deliveries } from "@workspace/db";
import { createBrowserPushRouter, type BrowserPushStorage } from "../src/routes/browser-push";
import { processBrowserPush, type PushTransport } from "../src/lib/browser-push-worker";
import { equalPushProof, openPushSecret, pushReceiptToken, sealPushSecret, validatePushDestination, validatePushSubscription } from "../src/lib/browser-push-security";
import { errorHandler, HttpError } from "../src/middlewares/errors";

function device(label: string) {
  const key = createECDH("prime256v1"); key.generateKeys();
  return { endpoint: `https://fcm.googleapis.com/fcm/send/push-test-${label}`, keys: { p256dh: key.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") } };
}
test("push secrets and subscription validation reject unsafe endpoints, malformed keys and destinations", () => {
  const cipher = sealPushSecret("test-only-vapid-value");
  assert.equal(cipher.includes("test-only-vapid-value"), false);
  assert.equal(openPushSecret(cipher), "test-only-vapid-value");
  assert.throws(() => openPushSecret(cipher + "bad"));
  assert.equal(equalPushProof("a", "a"), true); assert.equal(equalPushProof("a", "ab"), false);
  const valid = device("security");
  const vapid = webpush.generateVAPIDKeys();
  const wire = webpush.generateRequestDetails(valid, JSON.stringify({ title: "Offline encoding check" }), {
    vapidDetails: { subject: "mailto:contact@airdroplaunchpad.com", publicKey: vapid.publicKey, privateKey: vapid.privateKey }, TTL: 3600,
  });
  assert.equal(wire.method, "POST");
  assert.equal(Boolean(wire.body?.length), true);
  assert.equal(/^vapid /.test(String(wire.headers.Authorization ?? wire.headers.authorization)), true);
  assert.equal(validatePushSubscription(valid).endpoint, valid.endpoint);
  for (const endpoint of ["http://fcm.googleapis.com/a", "https://127.0.0.1/a", "https://fcm.googleapis.com.evil.invalid/a", "https://user:pass@fcm.googleapis.com/a", "https://fcm.googleapis.com:8443/a", "https://fcm.googleapis.com/a#fragment"]) {
    assert.throws(() => validatePushSubscription({ ...valid, endpoint }));
  }
  assert.throws(() => validatePushSubscription({ ...valid, keys: { ...valid.keys, auth: "invalid" } }));
  assert.equal(validatePushDestination("/blog?a=1"), "/blog?a=1");
  assert.equal(validatePushDestination("https://example.org/news"), "https://example.org/news");
  for (const url of ["javascript:alert(1)", "//evil.invalid", "/\\evil.invalid", "data:text/html,hi", "http://example.org"]) assert.throws(() => validatePushDestination(url));
});

test("push lifecycle enforces Admin access, private drafts, opt-in proofs, durable schedules, truthful outcomes and no duplicate sends", async () => {
  const namespace = `push_${process.pid}_${randomUUID().replaceAll("-", "")}`;
  await pool.query(`CREATE SCHEMA "${namespace}"`);
  const fixture = createDatabase(process.env.DATABASE_URL!, { options: `-c search_path=${namespace}` });
  try {
    for (const table of ["app_users", "admin_activity", "browser_push_categories", "browser_push_settings", "browser_push_subscriptions", "browser_push_notifications", "browser_push_deliveries", "browser_push_media"]) await fixture.pool.query(`CREATE TABLE "${table}" (LIKE public."${table}" INCLUDING ALL)`);
    const database = fixture.db;
    await database.insert(appUsers).values([
      { clerkUserId: "push-test-admin", role: "admin", emailVerifiedAt: new Date() },
      { clerkUserId: "push-test-user", role: "user", emailVerifiedAt: new Date() },
      { clerkUserId: "push-test-suspended", role: "admin", status: "suspended", emailVerifiedAt: new Date() },
    ]);
    const storage: BrowserPushStorage = {
      upload: async (scope) => ({ uploadURL: "https://storage.example.invalid/upload", objectPath: `/objects/projects/${scope}/${randomUUID()}` }),
      read: async () => "https://storage.example.invalid/preview",
      confirm: async (row) => ({ objectPath: row.objectPath + "-verified", temporaryObjectPath: row.objectPath, contentType: "image/webp", size: 120, width: 16, height: 16, confirmedAt: new Date() }),
      download: async () => Buffer.from("test-webp"),
    };
    const app = express();
    app.use(pinoHttp({ logger: pino({ level: "silent" }) })); app.use(express.json());
    app.use(((req, _res, next) => {
      (req as ExpressRequestWithAuth).auth = Object.assign(() => ({ userId: req.get("x-test-user-id") ?? null, tokenType: "session_token" }), { [Symbol.for("@clerk/express.auth")]: true }) as ExpressRequestWithAuth["auth"];
      next();
    }) satisfies RequestHandler);
    app.use("/api", createBrowserPushRouter(database, storage)); app.use(errorHandler);
    const admin = { "x-test-user-id": "push-test-admin" }, root = "/api/admin/browser-push", publicRoot = "/api/browser-push";
    for (const route of ["/settings", "/analytics", "/notifications", `/notifications/${randomUUID()}/deliveries`]) {
      await request(app).get(root + route).expect(401);
      await request(app).get(root + route).set("x-test-user-id", "push-test-user").expect(403);
      await request(app).get(root + route).set("x-test-user-id", "push-test-suspended").expect(403);
    }
    const uninitConfig = (await request(app).get(publicRoot + "/config").expect(200)).body;
    assert.equal(uninitConfig.enabled, false);
    assert.equal(uninitConfig.reason, null, "public config must never expose internal Admin setup messages");
    await request(app).put(root + "/settings").set(admin).send({ enabled: true, contactSubject: "mailto:contact@airdroplaunchpad.com", ttlSeconds: 86400 }).expect(409);
    const init = (await request(app).post(root + "/initialize").set(admin).send({}).expect(200)).body;
    assert.equal(init.configured, true); assert.equal(init.enabled, false); assert.equal("privateKey" in init, false);
    assert.equal(init.vapidStatus, "ready");
    const testResult = (await request(app).post(root + "/test").set(admin).send({}).expect(200)).body;
    assert.equal(testResult.ok, true);
    assert.equal(testResult.status, "passed");
    assert.equal((await request(app).post(root + "/initialize").set(admin).send({}).expect(200)).body.publicKey, init.publicKey);
    await request(app).put(root + "/settings").set(admin).send({ enabled: true, contactSubject: "not a contact", ttlSeconds: 86400 }).expect(400);
    const enabledSettings = (await request(app).put(root + "/settings").set(admin).send({ enabled: true, contactSubject: "mailto:contact@airdroplaunchpad.com", ttlSeconds: 86400 }).expect(200)).body;
    assert.equal(enabledSettings.activationHistory.length >= 2, true);
    const cats = (await request(app).get(root + "/categories").set(admin).expect(200)).body.items;
    assert.equal(cats.length, 9, "default 9 categories are seeded idempotently");
    const createdCat = (await request(app).post(root + "/categories").set(admin).send({ name: "Security Notice", description: "Urgent security alerts", enabled: true }).expect(201)).body;
    const editedCat = (await request(app).put(`${root}/categories/${createdCat.id}`).set(admin).send({ name: "Security Alerts", description: "Updated", enabled: true }).expect(200)).body;
    assert.equal(editedCat.name, "Security Alerts");
    const unusedCat = (await request(app).post(root + "/categories").set(admin).send({ name: "Temporary Category", enabled: true }).expect(201)).body;
    await request(app).delete(`${root}/categories/${unusedCat.id}`).set(admin).expect(200);
    const peers = [];
    for (const label of ["a", "b", "c"]) {
      const subscription = device(label);
      const reqBuilder = request(app).post(publicRoot + "/subscriptions");
      if (label === "a") reqBuilder.set("x-test-user-id", "push-test-user");
      const saved = (await reqBuilder.send({ subscription }).expect(200)).body;
      peers.push({ ...saved, subscription });
    }
    const allEst = (await request(app).get(root + "/audience-estimate?audienceType=all_subscribed").set(admin).expect(200)).body;
    assert.equal(allEst.eligibleSubscriptions, 3);
    const signedEst = (await request(app).get(root + "/audience-estimate?audienceType=signed_in_users").set(admin).expect(200)).body;
    assert.equal(signedEst.eligibleSubscriptions, 1);
    assert.equal(signedEst.estimatedUsers, 1);
    const stored = await database.select().from(subscriptions);
    assert.equal(stored.length, 3);
    assert.equal(JSON.stringify(stored).includes("/fcm/send/"), false);
    const a = peers[0];
    await request(app).post(`${publicRoot}/subscriptions/${a.id}/status`).send({ managementToken: "x".repeat(43) }).expect(403);
    await request(app).put(`${publicRoot}/subscriptions/${a.id}`).send({ managementToken: a.managementToken, active: true }).expect(409);
    await request(app).post(publicRoot + "/subscriptions").set("sec-fetch-site", "cross-site").send({ subscription: device("cross-site") }).expect(403);
    const draftBody = { title: "A real Admin announcement", message: "An isolated test, never sent to a real device.", destinationUrl: "/blog", categoryId: createdCat.id, audienceType: "all_subscribed", mediaId: null, mediaKind: "image", status: "draft", scheduledAt: null };
    let draft = (await request(app).post(root + "/notifications").set(admin).send(draftBody).expect(201)).body;
    assert.equal(draft.categoryName, "Security Alerts");
    await request(app).delete(`${root}/categories/${createdCat.id}`).set(admin).expect(409);
    const duplicated = (await request(app).post(`${root}/notifications/${draft.id}/duplicate`).set(admin).send({}).expect(201)).body;
    assert.equal(duplicated.status, "draft");
    assert.equal(duplicated.title.includes("(Copy)"), true);
    const archived = (await request(app).post(`${root}/notifications/${duplicated.id}/archive`).set(admin).send({ expectedVersion: duplicated.version }).expect(200)).body;
    assert.equal(Boolean(archived.archivedAt), true);
    const archivedList = (await request(app).get(root + "/notifications?status=archived").set(admin).expect(200)).body;
    assert.equal(archivedList.items.some((item: { id: string }) => item.id === duplicated.id), true);
    const restored = (await request(app).post(`${root}/notifications/${duplicated.id}/restore`).set(admin).send({ expectedVersion: archived.version }).expect(200)).body;
    assert.equal(restored.archivedAt, null);
    const toCancel = (await request(app).post(root + "/notifications").set(admin).send({ ...draftBody, title: "Scheduled Cancel Check", status: "scheduled", scheduledAt: new Date(Date.now() + 3600_000).toISOString() }).expect(201)).body;
    const cancelled = (await request(app).post(`${root}/notifications/${toCancel.id}/cancel`).set(admin).send({ expectedVersion: toCancel.version }).expect(200)).body;
    assert.equal(cancelled.status, "cancelled");
    const searched = (await request(app).get(root + "/notifications?search=Cancel&status=cancelled").set(admin).expect(200)).body;
    assert.equal(searched.items.length, 1);
    assert.equal((await database.select().from(deliveries)).length, 0, "saving a draft must never enqueue delivery");
    const upload = (await request(app).post(`${root}/notifications/${draft.id}/media`).set(admin).send({ contentType: "image/png", size: 120 }).expect(200)).body;
    await request(app).get(`${publicRoot}/media/${upload.mediaId}`).expect(404);
    await request(app).put(`${root}/notifications/${draft.id}`).set(admin).send({ ...draftBody, mediaId: upload.mediaId, expectedVersion: draft.version }).expect(400);
    await request(app).post(`${root}/media/${upload.mediaId}/confirm`).set(admin).send({}).expect(200);
    draft = (await request(app).put(`${root}/notifications/${draft.id}`).set(admin).send({ ...draftBody, mediaId: upload.mediaId, expectedVersion: draft.version }).expect(200)).body;
    assert.equal(draft.mediaPreviewUrl, "https://storage.example.invalid/preview");
    await request(app).get(`${publicRoot}/media/${upload.mediaId}`).expect(404); // Confirmed draft media stays private.
    await request(app).put(`${root}/notifications/${draft.id}`).set(admin).send({ ...draftBody, expectedVersion: 1 }).expect(409);
    await request(app).post(`${root}/notifications/${draft.id}/send`).set(admin).send({ expectedVersion: draft.version }).expect(202);
    await request(app).post(`${root}/notifications/${draft.id}/send`).set(admin).send({ expectedVersion: draft.version }).expect(409);
    let submissions = 0;
    const transport: PushTransport = async (sub, payload) => {
      submissions++;
      const data = JSON.parse(String(payload));
      assert.equal(data.destinationUrl, "/blog"); assert.equal(typeof data.token, "string");
      if (sub.endpoint.endsWith("-b")) throw { statusCode: 410, body: "must never be copied to history" };
      if (sub.endpoint.endsWith("-c")) throw Object.assign(new Error("must never be copied to history"), { code: "ETIMEDOUT" });
      return { statusCode: 201, headers: {}, body: "" };
    };
    await Promise.all([processBrowserPush(database, transport), processBrowserPush(database, transport)]);
    await processBrowserPush(database, transport);
    assert.equal(submissions, 3, "neither parallel workers nor subsequent ticks resubmit the same delivery");
    const detail = (await request(app).get(`${root}/notifications/${draft.id}`).set(admin).expect(200)).body;
    assert.equal(detail.status, "partial");
    assert.equal(detail.counts.accepted, 1); assert.equal(detail.counts.failed, 1); assert.equal(detail.counts.unknown, 1);
    assert.equal(detail.counts.displayRequests, 0, "provider acceptance is not browser display");
    const records = await database.select().from(deliveries);
    assert.equal(records.some((r) => r.reason?.includes("must never")), false);
    assert.equal(records.some((r) => r.reason?.includes("ETIMEDOUT")), true);
    assert.equal((await request(app).get(root + "/analytics").set(admin).expect(200)).body.activeSubscriptions, 2);
    await request(app).get(`${publicRoot}/media/${upload.mediaId}`).expect(200);
    const accepted = records.find((r) => r.status === "accepted")!;
    await request(app).post(publicRoot + "/receipts").send({ deliveryId: accepted.id, token: "wrong".repeat(10), type: "clicked" }).expect(403);
    const receipt = { deliveryId: accepted.id, token: pushReceiptToken(accepted.id), type: "clicked" };
    await request(app).post(publicRoot + "/receipts").send(receipt).expect(200);
    await request(app).post(publicRoot + "/receipts").send(receipt).expect(200);
    assert.equal((await request(app).get(root + "/analytics").set(admin).expect(200)).body.counts.clicks, 1);
    await request(app).put(`${publicRoot}/subscriptions/${a.id}`).send({ managementToken: a.managementToken, active: false }).expect(200);
    const [oldA] = await database.select().from(subscriptions).where(eq(subscriptions.id, a.id));
    assert.equal(oldA.active, false);
    const reconnected = (await request(app).post(publicRoot + "/subscriptions").send({ subscription: a.subscription, previousSubscriptionId: a.id, managementToken: a.managementToken }).expect(200)).body;
    assert.equal(reconnected.id, a.id); assert.notEqual(reconnected.managementToken, a.managementToken);
    await request(app).post(`${publicRoot}/subscriptions/${a.id}/status`).send({ managementToken: a.managementToken }).expect(403);
    const scheduled = (await request(app).post(root + "/notifications").set(admin).send({ ...draftBody, status: "scheduled", scheduledAt: new Date(Date.now() + 3600_000).toISOString() }).expect(201)).body;
    await processBrowserPush(database, transport);
    assert.equal(submissions, 3, "future schedules are not sent early");
    await request(app).delete(`${root}/notifications/${scheduled.id}`).set(admin).send({ expectedVersion: scheduled.version }).expect(200);
    await processBrowserPush(database, transport, new Date(Date.now() + 7200_000));
    assert.equal(submissions, 3, "deleted schedules never send");
    const onTime = (await request(app).post(root + "/notifications").set(admin).send({ ...draftBody, status: "scheduled", scheduledAt: new Date(Date.now() + 60_000).toISOString() }).expect(201)).body;
    let scheduledCalls = 0;
    const acceptedTransport: PushTransport = async () => { scheduledCalls++; return { statusCode: 201, headers: {}, body: "" }; };
    await processBrowserPush(database, acceptedTransport, new Date(Date.now() + 90_000));
    await processBrowserPush(database, acceptedTransport, new Date(Date.now() + 90_000));
    assert.equal(scheduledCalls, 2, "due schedules snapshot active devices exactly once");
    const [scheduledResult] = await database.select().from(notifications).where(eq(notifications.id, onTime.id));
    assert.equal(scheduledResult.status, "sent");
    const cancelDraft = (await request(app).post(root + "/notifications").set(admin).send(draftBody).expect(201)).body;
    const cancelQueued = (await request(app).post(`${root}/notifications/${cancelDraft.id}/send`).set(admin).send({ expectedVersion: cancelDraft.version }).expect(202)).body;
    await request(app).delete(`${root}/notifications/${cancelDraft.id}`).set(admin).send({ expectedVersion: cancelQueued.version }).expect(200);
    await processBrowserPush(database, acceptedTransport);
    assert.equal(scheduledCalls, 2, "deleting a queued notification cancels pending sends");
    const crashDraft = (await request(app).post(root + "/notifications").set(admin).send(draftBody).expect(201)).body;
    await request(app).post(`${root}/notifications/${crashDraft.id}/send`).set(admin).send({ expectedVersion: crashDraft.version }).expect(202);
    const crashRows = await database.select().from(deliveries).where(eq(deliveries.notificationId, crashDraft.id));
    await database.update(deliveries).set({ status: "attempting", attemptedAt: new Date(Date.now() - 120_000) }).where(eq(deliveries.id, crashRows[0].id));
    await database.update(deliveries).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(deliveries.id, crashRows[1].id));
    await database.update(settings).set({ enabled: false });
    await processBrowserPush(database, acceptedTransport);
    assert.equal(scheduledCalls, 2, "interrupted and expired submissions are not retried, even across a pause");
    const recoveredRows = await database.select().from(deliveries).where(eq(deliveries.notificationId, crashDraft.id));
    assert.deepEqual(recoveredRows.map((r) => r.status).sort(), ["skipped", "unknown"]);
    const [crashResult] = await database.select().from(notifications).where(eq(notifications.id, crashDraft.id));
    assert.equal(crashResult.status, "failed", "paused batches still reconcile known final outcomes");
    await database.update(settings).set({ enabled: true });
    await database.update(subscriptions).set({ active: false });
    const noPeers = (await request(app).post(root + "/notifications").set(admin).send(draftBody).expect(201)).body;
    await request(app).post(`${root}/notifications/${noPeers.id}/send`).set(admin).send({ expectedVersion: noPeers.version }).expect(409);
    const due = (await request(app).post(root + "/notifications").set(admin).send({ ...draftBody, status: "scheduled", scheduledAt: new Date(Date.now() + 60_000).toISOString() }).expect(201)).body;
    await processBrowserPush(database, transport, new Date(Date.now() + 120_000));
    const [failed] = await database.select().from(notifications).where(eq(notifications.id, due.id));
    assert.equal(failed.failureCode, "PUSH_NO_SUBSCRIBERS");
    const [keyRow] = await database.select().from(settings);
    assert.equal(Boolean(keyRow.privateKeyCipher), true); assert.equal(keyRow.privateKeyCipher!.startsWith("v1."), true);
    const history = (await request(app).get(`${root}/notifications/${draft.id}/deliveries?page=1`).set(admin).expect(200)).body;
    assert.equal(history.total, 3); assert.equal(JSON.stringify(history).includes("subscriptionCipher"), false);
  } finally {
    await fixture.pool.end(); await pool.query(`DROP SCHEMA "${namespace}" CASCADE`);
  }
});
after(async () => { await pool.end(); });
