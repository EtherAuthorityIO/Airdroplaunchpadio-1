import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import type { ExpressRequestWithAuth } from "@clerk/express";
import request from "supertest";
import pino from "pino";
import pinoHttp from "pino-http";
import { and, eq } from "drizzle-orm";
import { createDatabase, pool, appUsers, newsletterDeliveryJobs, newsletterSubscribers, newsletterSubscriptionEvents, newsletterSuppressions } from "@workspace/db";
import { createNewsletterRouter } from "../src/routes/newsletter";
import { newsletterCapability, newsletterEmailHash } from "../src/lib/newsletter-security";
import { errorHandler } from "../src/middlewares/errors";

after(async () => { await pool.end(); });

test("newsletter subscription, confirmation, unsubscribe and Admin lifecycle work without sending mail", async () => {
  const namespace = `newsletter_${process.pid}_${randomUUID().replaceAll("-", "")}`;
  const previousEnv = {
    APP_ENV: process.env.APP_ENV,
    SESSION_SECRET: process.env.SESSION_SECRET,
    PUBLIC_SITE_URL: process.env.PUBLIC_SITE_URL,
    ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  };
  process.env.APP_ENV = "development";
  process.env.SESSION_SECRET = "newsletter-isolated-test-session-secret-123456";
  process.env.PUBLIC_SITE_URL = "https://airdroplaunchpad.com";
  process.env.ALLOWED_ORIGINS = "https://airdroplaunchpad.com";

  await pool.query(`CREATE SCHEMA "${namespace}"`);
  const fixture = createDatabase(process.env.DATABASE_URL!, { options: `-c search_path=${namespace}` });
  const email = `newsletter-${randomUUID()}@example.invalid`;
  const normalizedEmail = email.toLowerCase();
  const adminId = `newsletter-admin-${randomUUID()}`;
  const userId = `newsletter-user-${randomUUID()}`;
  const ip = `198.51.${Math.floor(Math.random() * 254) + 1}.${Math.floor(Math.random() * 254) + 1}`;
  try {
    for (const table of [
      "app_users",
      "admin_activity",
      "newsletter_delivery_jobs",
      "newsletter_rate_events",
      "newsletter_subscribers",
      "newsletter_subscription_events",
      "newsletter_suppressions",
    ]) {
      await fixture.pool.query(`CREATE TABLE "${table}" (LIKE public."${table}" INCLUDING ALL)`);
    }
    await fixture.db.insert(appUsers).values([
      { clerkUserId: adminId, email: `${adminId}@example.invalid`, normalizedEmail: `${adminId}@example.invalid`, role: "admin", emailVerifiedAt: new Date() },
      { clerkUserId: userId, email: `${userId}@example.invalid`, normalizedEmail: `${userId}@example.invalid`, role: "user", emailVerifiedAt: new Date() },
    ]);

    const app = express();
    app.set("trust proxy", 1);
    app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
    app.use(express.json());
    app.use(express.urlencoded({ extended: false }));
    app.use(((req, _res, next) => {
      const auth = Object.assign(
        () => ({ userId: req.get("x-test-user-id") ?? null, tokenType: "session_token" }),
        { [Symbol.for("@clerk/express.auth")]: true },
      );
      (req as ExpressRequestWithAuth).auth = auth as ExpressRequestWithAuth["auth"];
      next();
    }) satisfies RequestHandler);
    app.use("/api", createNewsletterRouter(fixture.db));
    app.use(errorHandler);

    const adminHeaders = { "x-test-user-id": adminId, "x-forwarded-for": ip };
    const userHeaders = { "x-test-user-id": userId, "x-forwarded-for": ip };
    const publicHeaders = { "x-forwarded-for": ip };
    const adminBase = "/api/admin/newsletter";

    await request(app).post("/api/newsletter/subscriptions").set(publicHeaders)
      .send({ email, consent: false }).expect(400);
    await request(app).get(`${adminBase}/subscribers`).set(publicHeaders).expect(401);
    await request(app).get(`${adminBase}/subscribers`).set(userHeaders).expect(403);

    const pendingResponse = await request(app).post("/api/newsletter/subscriptions").set(publicHeaders)
      .send({ email: email.toUpperCase(), consent: true }).expect(202);
    assert.match(pendingResponse.body.message, /If this address still needs confirmation/);
    const [pending] = await fixture.db.select().from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.canonicalEmail, normalizedEmail)).limit(1);
    assert.ok(pending);
    assert.equal(pending.status, "pending");
    assert.equal(pending.confirmedAt, null);
    const [queuedDelivery] = await fixture.db.select().from(newsletterDeliveryJobs)
      .where(eq(newsletterDeliveryJobs.subscriberId, pending.id)).limit(1);
    assert.equal(queuedDelivery?.status, "queued");
    assert.equal(queuedDelivery?.publicOrigin, "https://airdroplaunchpad.com");
    assert.equal((await fixture.db.select().from(appUsers).where(eq(appUsers.normalizedEmail, normalizedEmail))).length, 0);

    await request(app).patch(`${adminBase}/subscribers/${pending.id}`).set(adminHeaders)
      .send({ status: "active" }).expect(409);

    const listed = await request(app).get(`${adminBase}/subscribers`)
      .query({ search: email, status: "pending", page: 1, pageSize: 10 })
      .set(adminHeaders).expect(200);
    assert.equal(listed.body.total, 1);
    assert.equal(listed.body.items[0].email, email);
    assert.equal(listed.body.items[0].deliveryStatus, "queued");
    assert.ok(listed.body.pendingCount >= 1);

    const confirmationToken = newsletterCapability(process.env.SESSION_SECRET!, "confirmation", pending.id, pending.confirmationVersion);
    const confirmationQuery = { subscriberId: pending.id, version: pending.confirmationVersion, token: confirmationToken };
    await request(app).get("/api/newsletter/confirm").query(confirmationQuery).expect(200);
    assert.equal((await fixture.db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.id, pending.id)))[0]?.status, "pending");
    await request(app).post("/api/newsletter/confirm").send({ ...confirmationQuery, token: "f".repeat(64) }).expect(400);
    await request(app).post("/api/newsletter/confirm").send(confirmationQuery).expect(200)
      .expect(({ body }) => assert.equal(body.status, "active"));

    const duplicateResponse = await request(app).post("/api/newsletter/subscriptions").set(publicHeaders)
      .send({ email, consent: true }).expect(202);
    assert.match(duplicateResponse.body.message, /Already confirmed subscriptions remain active/);
    assert.equal((await fixture.db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.canonicalEmail, normalizedEmail))).length, 1);
    assert.equal((await fixture.db.select().from(newsletterDeliveryJobs).where(eq(newsletterDeliveryJobs.subscriberId, pending.id))).length, 1);

    await request(app).patch(`${adminBase}/subscribers/${pending.id}`).set(adminHeaders)
      .send({ status: "deactivated" }).expect(200);
    await request(app).patch(`${adminBase}/subscribers/${pending.id}`).set(adminHeaders)
      .send({ status: "active" }).expect(200);

    const unsubscribeToken = newsletterCapability(process.env.SESSION_SECRET!, "unsubscribe", `subscriber:${pending.id}`);
    const unsubscribeBody = { subjectType: "subscriber", subjectId: pending.id, token: unsubscribeToken };
    await request(app).get("/api/newsletter/unsubscribe").query(unsubscribeBody).expect(200);
    assert.equal((await fixture.db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.id, pending.id)))[0]?.status, "active");
    await request(app).post("/api/newsletter/unsubscribe").send(unsubscribeBody).expect(200)
      .expect(({ body }) => assert.equal(body.status, "unsubscribed"));
    const emailHash = newsletterEmailHash(process.env.SESSION_SECRET!, normalizedEmail);
    assert.equal((await fixture.db.select().from(newsletterSuppressions).where(eq(newsletterSuppressions.canonicalEmailHash, emailHash))).length, 1);
    await request(app).patch(`${adminBase}/subscribers/${pending.id}`).set(adminHeaders)
      .send({ status: "active" }).expect(409);

    await request(app).post("/api/newsletter/subscriptions").set(publicHeaders)
      .send({ email, consent: true }).expect(202);
    const [renewed] = await fixture.db.select().from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.id, pending.id)).limit(1);
    assert.equal(renewed?.status, "pending");
    assert.equal((await fixture.db.select().from(newsletterSuppressions).where(eq(newsletterSuppressions.canonicalEmailHash, emailHash))).length, 1);
    assert.ok(renewed);
    const renewedToken = newsletterCapability(process.env.SESSION_SECRET!, "confirmation", renewed.id, renewed.confirmationVersion);
    await request(app).get("/api/newsletter/confirm")
      .query({ subscriberId: renewed.id, version: renewed.confirmationVersion, token: renewedToken }).expect(200);
    await request(app).post("/api/newsletter/confirm")
      .send({ subscriberId: renewed.id, version: renewed.confirmationVersion, token: renewedToken }).expect(200);
    assert.equal((await fixture.db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.id, pending.id)))[0]?.status, "active");
    assert.equal((await fixture.db.select().from(newsletterSuppressions).where(eq(newsletterSuppressions.canonicalEmailHash, emailHash))).length, 0);

    const unsubscribes = await request(app).get(`${adminBase}/unsubscribes`)
      .query({ search: email, page: 1, pageSize: 10 }).set(adminHeaders).expect(200);
    assert.equal(unsubscribes.body.total, 1);
    assert.equal(unsubscribes.body.items[0].email, email);
    const exported = await request(app).get(`${adminBase}/export`)
      .query({ search: email, status: "all" }).set(adminHeaders).expect(200);
    assert.equal(exported.body.items[0].email, email);

    await request(app).delete(`${adminBase}/subscribers/${pending.id}`).set(adminHeaders).expect(200)
      .expect(({ body }) => assert.equal(body.removed, true));
    assert.equal((await fixture.db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.id, pending.id)))[0]?.status, "removed");
    assert.equal((await fixture.db.select().from(newsletterSuppressions).where(eq(newsletterSuppressions.canonicalEmailHash, emailHash))).length, 1);
    const hiddenRemoved = await request(app).get(`${adminBase}/subscribers`).query({ search: email, status: "all" }).set(adminHeaders).expect(200);
    assert.equal(hiddenRemoved.body.total, 0);
    assert.ok((await fixture.db.select().from(newsletterSubscriptionEvents).where(and(
      eq(newsletterSubscriptionEvents.email, email),
      eq(newsletterSubscriptionEvents.action, "unsubscribed"),
    ))).length >= 1);
    assert.equal((await fixture.db.select().from(newsletterSubscriptionEvents).where(and(
      eq(newsletterSubscriptionEvents.email, email),
      eq(newsletterSubscriptionEvents.action, "admin_removed"),
    ))).length, 1);
  } finally {
    await fixture.pool.end();
    await pool.query(`DROP SCHEMA "${namespace}" CASCADE`);
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
