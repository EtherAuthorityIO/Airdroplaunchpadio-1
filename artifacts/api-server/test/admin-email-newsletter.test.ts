import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import type { ExpressRequestWithAuth } from "@clerk/express";
import pino from "pino";
import pinoHttp from "pino-http";
import request from "supertest";
import { eq } from "drizzle-orm";
import {
  appUsers,
  createDatabase,
  emailCampaignRecipients,
  emailCampaigns,
  inAppNotifications,
  newsletterSubscribers,
  newsletterSuppressions,
  pool,
} from "@workspace/db";
import { createAdminEmailRouter } from "../src/routes/admin-email";
import { hasCurrentMarketingConsent } from "../src/lib/email-worker";
import { newsletterEmailHash } from "../src/lib/newsletter-security";
import { errorHandler } from "../src/middlewares/errors";
import type { getEmailProviderStatus } from "../src/lib/email-delivery";

after(async () => { await pool.end(); });

test("Admin email audience includes confirmed visitors, deduplicates accounts and queues one recipient per address", async () => {
  const namespace = `admin_mail_${process.pid}_${randomUUID().replaceAll("-", "")}`;
  const previousEnv = {
    APP_ENV: process.env.APP_ENV,
    SESSION_SECRET: process.env.SESSION_SECRET,
    PUBLIC_SITE_URL: process.env.PUBLIC_SITE_URL,
    ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  };
  process.env.APP_ENV = "development";
  process.env.SESSION_SECRET = "newsletter-admin-email-test-session-secret-123456";
  process.env.PUBLIC_SITE_URL = "https://airdroplaunchpad.com";
  process.env.ALLOWED_ORIGINS = "https://airdroplaunchpad.com";
  await pool.query(`CREATE SCHEMA "${namespace}"`);
  const fixture = createDatabase(process.env.DATABASE_URL!, { options: `-c search_path=${namespace}` });
  const suffix = randomUUID();
  const adminId = `email-admin-${suffix}`;
  const marketingAccountId = `marketing-account-${suffix}`;
  const serviceAccountId = `service-account-${suffix}`;
  const sharedEmail = `shared-${suffix}@example.invalid`;
  const visitorEmail = `visitor-${suffix}@example.invalid`;
  const pendingEmail = `pending-${suffix}@example.invalid`;
  const now = new Date();
  try {
    for (const table of [
      "app_users",
      "admin_activity",
      "email_campaigns",
      "email_campaign_recipients",
      "email_settings",
      "in_app_notifications",
      "newsletter_subscribers",
      "newsletter_suppressions",
    ]) {
      await fixture.pool.query(`CREATE TABLE "${table}" (LIKE public."${table}" INCLUDING ALL)`);
    }
    await fixture.db.insert(appUsers).values([
      { clerkUserId: adminId, email: `${adminId}@example.invalid`, normalizedEmail: `${adminId}@example.invalid`, role: "admin", emailVerifiedAt: now },
      { clerkUserId: marketingAccountId, email: sharedEmail, normalizedEmail: sharedEmail, role: "user", emailVerifiedAt: now, marketingSubscribed: true, marketingSubscribedAt: now },
      { clerkUserId: serviceAccountId, email: `service-${suffix}@example.invalid`, normalizedEmail: `service-${suffix}@example.invalid`, role: "user", emailVerifiedAt: now, marketingSubscribed: false },
    ]);
    const subscriberRows = [
      { email: sharedEmail, canonicalEmail: sharedEmail, status: "active", consentedAt: now, confirmedAt: now, confirmationVersion: 1, createdAt: now, updatedAt: now },
      { email: visitorEmail, canonicalEmail: visitorEmail, status: "active", consentedAt: now, confirmedAt: now, confirmationVersion: 1, createdAt: now, updatedAt: now },
      { email: pendingEmail, canonicalEmail: pendingEmail, status: "pending", consentedAt: now, confirmationVersion: 1, createdAt: now, updatedAt: now },
    ];
    const subscribers = await fixture.db.insert(newsletterSubscribers).values(subscriberRows).returning();
    const providerReady: Awaited<ReturnType<typeof getEmailProviderStatus>> = {
      provider: "hostinger_smtp",
      connection: "ready",
      senderDomain: "airdroplaunchpad.com",
      authenticated: true,
      message: "Test transport is ready.",
    };

    const app = express();
    app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
    app.use(express.json());
    app.use(((req, _res, next) => {
      const auth = Object.assign(
        () => ({ userId: req.get("x-test-user-id") ?? null, tokenType: "session_token" }),
        { [Symbol.for("@clerk/express.auth")]: true },
      );
      (req as ExpressRequestWithAuth).auth = auth as ExpressRequestWithAuth["auth"];
      next();
    }) satisfies RequestHandler);
    app.use("/api", createAdminEmailRouter(fixture.db, async () => providerReady));
    app.use(errorHandler);

    const admin = { "x-test-user-id": adminId };
    const user = { "x-test-user-id": marketingAccountId };
    const recipientsEndpoint = "/api/admin/email/recipients";
    await request(app).get(recipientsEndpoint).expect(401);
    await request(app).get(recipientsEndpoint).set(user).expect(403);

    const subscribed = await request(app).get(recipientsEndpoint).query({ audience: "subscribed", page: 1, pageSize: 10 }).set(admin).expect(200);
    assert.equal(subscribed.body.total, 2);
    const shared = subscribed.body.items.find((item: { email: string }) => item.email === sharedEmail);
    const visitor = subscribed.body.items.find((item: { email: string }) => item.email === visitorEmail);
    assert.equal(shared.source, "account");
    assert.equal(shared.clerkUserId, marketingAccountId);
    assert.equal(shared.newsletterSubscriberId, subscribers.find((item) => item.email === sharedEmail)?.id);
    assert.equal(visitor.source, "newsletter");
    assert.equal(visitor.clerkUserId, null);
    assert.equal(visitor.newsletterSubscriberId, subscribers.find((item) => item.email === visitorEmail)?.id);
    assert.equal(visitor.registeredAt, null);
    assert.equal(visitor.marketingSubscribed, true);
    assert.ok(!subscribed.body.items.some((item: { email: string }) => item.email === pendingEmail));

    const allRegistered = await request(app).get(recipientsEndpoint).query({ audience: "all_registered", page: 1, pageSize: 10 }).set(admin).expect(200);
    assert.equal(allRegistered.body.total, 3);
    assert.ok(!allRegistered.body.items.some((item: { email: string }) => item.email === visitorEmail));

    const campaignResponse = await request(app).post("/api/admin/email/campaigns").set(admin).send({
      subject: "Test campaign",
      body: "Test campaign body",
      category: "marketing",
      audience: "subscribed",
    });
    assert.equal(campaignResponse.status, 202, JSON.stringify(campaignResponse.body));
    const campaign = campaignResponse;
    assert.equal(campaign.body.recipientCount, 2);
    const [savedCampaign] = await fixture.db.select().from(emailCampaigns)
      .where(eq(emailCampaigns.id, campaign.body.id)).limit(1);
    assert.equal(savedCampaign?.publicOrigin, "https://airdroplaunchpad.com");
    const queued = await fixture.db.select().from(emailCampaignRecipients)
      .where(eq(emailCampaignRecipients.campaignId, campaign.body.id));
    assert.equal(queued.length, 2);
    assert.equal(queued.filter((item) => item.email === sharedEmail).length, 1);
    assert.equal(queued.find((item) => item.email === sharedEmail)?.newsletterSubscriberId, shared.newsletterSubscriberId);
    assert.equal(queued.find((item) => item.email === visitorEmail)?.clerkUserId, null);
    assert.equal(queued.find((item) => item.email === visitorEmail)?.newsletterSubscriberId, visitor.newsletterSubscriberId);
    assert.equal((await fixture.db.select().from(inAppNotifications)).length, 1);
    const visitorRecipient = queued.find((item) => item.email === visitorEmail);
    assert.ok(visitorRecipient);
    assert.equal(await hasCurrentMarketingConsent(visitorRecipient, fixture.db), true);
    await fixture.db.insert(newsletterSuppressions).values({
      canonicalEmailHash: newsletterEmailHash(process.env.SESSION_SECRET!, visitorEmail),
      reason: "unsubscribed",
      createdAt: now,
    });
    assert.equal(await hasCurrentMarketingConsent(visitorRecipient, fixture.db), false);
  } finally {
    await fixture.pool.end();
    await pool.query(`DROP SCHEMA "${namespace}" CASCADE`);
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
