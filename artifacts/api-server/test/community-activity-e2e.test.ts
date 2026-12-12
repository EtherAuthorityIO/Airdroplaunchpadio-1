import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import pino from "pino";
import pinoHttp from "pino-http";
import request from "supertest";
import type { ExpressRequestWithAuth } from "@clerk/express";
import {
  appUsers,
  communityActivities,
  communityActivitySettings,
  createDatabase,
  pool,
} from "@workspace/db";
import { dispatchCommunityActivityPopups } from "../src/lib/community-activity-worker";
import { createCommunityActivityRouter } from "../src/routes/community-activity";
import { errorHandler } from "../src/middlewares/errors";

after(async () => { await pool.end(); });

const silentLogger = pino({ level: "silent" });

function testAuthMiddleware(): RequestHandler {
  return (req, _res, next) => {
    const userId = req.get("x-test-user-id") || null;
    const authHandler = Object.assign(
      () => ({ userId, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    ) as ExpressRequestWithAuth["auth"];
    (req as ExpressRequestWithAuth).auth = authHandler;
    next();
  };
}

test("Admin API settings persist and control database-backed popup dispatch", async () => {
  const namespace = `activity_e2e_${process.pid}_${randomUUID().replaceAll("-", "")}`;
  await pool.query(`CREATE SCHEMA "${namespace}"`);
  const fixture = createDatabase(process.env.DATABASE_URL!, {
    options: `-c search_path=${namespace}`,
    application_name: "community-activity-e2e",
  });

  try {
    await fixture.pool.query(`
      CREATE TABLE app_users (
        clerk_user_id text PRIMARY KEY,
        internal_user_id uuid NOT NULL DEFAULT gen_random_uuid(),
        email text,
        normalized_email text,
        password_hash text,
        email_verified_at timestamptz,
        country_name text,
        country_code text,
        marketing_subscribed boolean NOT NULL DEFAULT false,
        marketing_subscribed_at timestamptz,
        role text NOT NULL DEFAULT 'user',
        project_desk_access boolean NOT NULL DEFAULT false,
        status text NOT NULL DEFAULT 'active',
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE community_activity_settings (
        id text PRIMARY KEY CHECK (id = 'primary'),
        public_enabled boolean NOT NULL DEFAULT true,
        notifications_per_minute integer NOT NULL DEFAULT 1,
        enabled_event_types jsonb NOT NULL DEFAULT '["user_joined","task_completed","referral_reward_accrued","claim_verified","deposit_verified","withdrawal_verified"]',
        minimum_interval_seconds integer NOT NULL DEFAULT 1,
        popup_duration_seconds integer NOT NULL DEFAULT 5,
        max_simultaneous_popups integer NOT NULL DEFAULT 1,
        updated_by text REFERENCES app_users(clerk_user_id) ON DELETE SET NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE admin_activity (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        actor_user_id text REFERENCES app_users(clerk_user_id) ON DELETE SET NULL,
        action text NOT NULL,
        target_id text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE community_activities (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        actor_user_id text REFERENCES app_users(clerk_user_id) ON DELETE SET NULL,
        country_name text,
        country_code text,
        event_type text NOT NULL,
        campaign_id uuid,
        campaign_name text,
        token_symbol text,
        amount numeric(78, 18),
        popup_status text NOT NULL DEFAULT 'pending',
        popup_published_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    const fixtureDb = fixture.db;
    await fixtureDb.insert(appUsers).values([
      { clerkUserId: "activity-e2e-admin", role: "admin", status: "active" },
      { clerkUserId: "activity-e2e-member", role: "user", status: "active" },
    ]);

    const app = express();
    app.use(pinoHttp({ logger: silentLogger }));
    app.use(express.json());
    app.use(testAuthMiddleware());
    app.use("/api", createCommunityActivityRouter(fixtureDb));
    app.use(errorHandler);

    const settingsPath = "/api/admin/community-activity/settings";
    const emptyFallback = await request(app).get("/api/community/activities").expect(200);
    assert.equal(emptyFallback.body.mode, "fallback");
    assert.ok(emptyFallback.body.fallbackEvents.every((item: { source: string }) => item.source === "demo"));
    assert.equal((await fixtureDb.select().from(communityActivities)).length, 0, "fallback requests must not insert activity");
    const [historical] = await fixtureDb.insert(communityActivities).values({
      eventType: "user_joined", countryName: "India", countryCode: "IN",
      popupStatus: "published", createdAt: new Date(Date.now() - 180_000), popupPublishedAt: new Date(Date.now() - 180_000),
    }).returning();
    const historyFallback = await request(app).get("/api/community/activities").expect(200);
    assert.equal(historyFallback.body.mode, "fallback");
    assert.equal(historyFallback.body.popupEvents.length, 0);
    assert.equal(historyFallback.body.fallbackEvents[0].id, historical.id);
    assert.equal(historyFallback.body.fallbackEvents[0].source, "historical");
    assert.equal(historyFallback.body.fallbackEvents[0].occurredAt, historical.createdAt.toISOString());
    assert.equal((await fixtureDb.select().from(communityActivities)).length, 1);
    const [fresh] = await fixtureDb.insert(communityActivities).values({ eventType: "blog_viewed" }).returning();
    const live = await request(app).get("/api/community/activities").expect(200);
    assert.equal(live.body.mode, "live", "pending real activity suppresses fallback before dispatch");
    assert.deepEqual(live.body.fallbackEvents, []);
    const [expired] = await fixtureDb.insert(communityActivities).values({
      eventType: "user_joined", createdAt: new Date(Date.now() - 180_000),
    }).returning();
    await dispatchCommunityActivityPopups(new Date(), fixtureDb);
    const afterDispatch = await fixtureDb.select().from(communityActivities);
    assert.equal(afterDispatch.find((item) => item.id === expired.id)?.popupStatus, "skipped");
    assert.equal(afterDispatch.find((item) => item.id === fresh.id)?.popupStatus, "published");
    const delivered = await request(app).get("/api/community/activities").expect(200);
    assert.equal(delivered.body.mode, "live");
    assert.equal(delivered.body.popupEvents[0].id, fresh.id);
    assert.deepEqual(delivered.body.fallbackEvents, []);
    await fixtureDb.delete(communityActivities);

    const initialSettings = await request(app).get(settingsPath)
      .set("x-test-user-id", "activity-e2e-admin")
      .expect(200);
    assert.equal(initialSettings.body.minimumIntervalSeconds, 1);
    assert.equal(initialSettings.body.maxSimultaneousPopups, 1);

    await request(app).put(settingsPath)
      .send({
        publicEnabled: true,
        notificationsPerMinute: 3,
        enabledEventTypes: ["user_joined"],
        popupDurationSeconds: 5,
        minimumIntervalSeconds: 1,
        maxSimultaneousPopups: 1,
      })
      .expect(401);

    await request(app).put(settingsPath)
      .set("x-test-user-id", "activity-e2e-member")
      .send({
        publicEnabled: true,
        notificationsPerMinute: 1,
        enabledEventTypes: ["task_completed"],
        popupDurationSeconds: 6,
        minimumIntervalSeconds: 1,
        maxSimultaneousPopups: 1,
      })
      .expect(403);

    const saved = await request(app).put(settingsPath)
      .set("x-test-user-id", "activity-e2e-admin")
      .send({
        publicEnabled: true,
        notificationsPerMinute: 3,
        enabledEventTypes: ["user_joined"],
        popupDurationSeconds: 5,
        minimumIntervalSeconds: 1,
        maxSimultaneousPopups: 1,
      })
      .expect(200);
    assert.deepEqual(saved.body, {
      publicEnabled: true,
      notificationsPerMinute: 3,
      enabledEventTypes: ["user_joined"],
      popupDurationSeconds: 5,
      minimumIntervalSeconds: 1,
      maxSimultaneousPopups: 1,
    });

    const reloaded = await request(app).get(settingsPath)
      .set("x-test-user-id", "activity-e2e-admin")
      .expect(200);
    assert.deepEqual(reloaded.body, saved.body);
    const [storedSettings] = await fixtureDb.select().from(communityActivitySettings);
    assert.equal(storedSettings.updatedBy, "activity-e2e-admin");
    assert.equal(storedSettings.minimumIntervalSeconds, 1);
    assert.equal(storedSettings.maxSimultaneousPopups, 1);

    const tunedSettings = await request(app).put(settingsPath)
      .set("x-test-user-id", "activity-e2e-admin")
      .send({
        publicEnabled: true,
        notificationsPerMinute: 3,
        enabledEventTypes: ["user_joined"],
        popupDurationSeconds: 5,
        minimumIntervalSeconds: 10,
        maxSimultaneousPopups: 2,
      })
      .expect(200);
    assert.equal(tunedSettings.body.minimumIntervalSeconds, 10);
    assert.equal(tunedSettings.body.maxSimultaneousPopups, 2);
    const tunedReloaded = await request(app).get(settingsPath)
      .set("x-test-user-id", "activity-e2e-admin")
      .expect(200);
    assert.equal(tunedReloaded.body.minimumIntervalSeconds, 10);
    assert.equal(tunedReloaded.body.maxSimultaneousPopups, 2);
    const [tunedStoredSettings] = await fixtureDb.select().from(communityActivitySettings);
    assert.equal(tunedStoredSettings.minimumIntervalSeconds, 10);
    assert.equal(tunedStoredSettings.maxSimultaneousPopups, 2);

    await request(app).put(settingsPath)
      .set("x-test-user-id", "activity-e2e-admin")
      .send({
        publicEnabled: true,
        notificationsPerMinute: 3,
        enabledEventTypes: ["user_joined"],
        popupDurationSeconds: 5,
        minimumIntervalSeconds: 61,
        maxSimultaneousPopups: 2,
      })
      .expect(400);

    await request(app).put(settingsPath)
      .set("x-test-user-id", "activity-e2e-admin")
      .send({
        publicEnabled: true,
        notificationsPerMinute: 3,
        enabledEventTypes: ["user_joined"],
        popupDurationSeconds: 5,
        minimumIntervalSeconds: 1,
        maxSimultaneousPopups: 4,
      })
      .expect(400);

    await request(app).put(settingsPath)
      .set("x-test-user-id", "activity-e2e-admin")
      .send({
        publicEnabled: true,
        notificationsPerMinute: 3,
        enabledEventTypes: ["user_joined"],
        popupDurationSeconds: 5,
        minimumIntervalSeconds: 1,
        maxSimultaneousPopups: 1,
      })
      .expect(200);

    await request(app).put(settingsPath)
      .set("x-test-user-id", "activity-e2e-member")
      .send({
        publicEnabled: true,
        notificationsPerMinute: 1,
        enabledEventTypes: ["task_completed"],
        popupDurationSeconds: 6,
      })
      .expect(403);
    const unchanged = await request(app).get(settingsPath)
      .set("x-test-user-id", "activity-e2e-admin")
      .expect(200);
    assert.equal(unchanged.body.notificationsPerMinute, 3);
    assert.deepEqual(unchanged.body.enabledEventTypes, ["user_joined"]);

    const firstPublishAt = new Date("2026-06-01T00:00:00.000Z");
    await fixtureDb.insert(communityActivities).values([
      { eventType: "user_joined", createdAt: new Date(firstPublishAt.getTime() - 3_000) },
      { eventType: "task_completed", createdAt: new Date(firstPublishAt.getTime() - 2_000) },
      { eventType: "user_joined", createdAt: new Date(firstPublishAt.getTime() - 1_000) },
    ]);
    await dispatchCommunityActivityPopups(firstPublishAt, fixtureDb);

    let events = await fixtureDb.select().from(communityActivities).orderBy(communityActivities.createdAt);
    assert.deepEqual(events.map(({ popupStatus }) => popupStatus), ["published", "skipped", "pending"]);
    assert.equal(events[0].popupPublishedAt?.toISOString(), firstPublishAt.toISOString());

    // A second event cannot overlap the active popup, even after the minimum interval has elapsed.
    await dispatchCommunityActivityPopups(new Date(firstPublishAt.getTime() + 1_000), fixtureDb);
    events = await fixtureDb.select().from(communityActivities).orderBy(communityActivities.createdAt);
    assert.deepEqual(events.map(({ popupStatus }) => popupStatus), ["published", "skipped", "pending"]);

    // The next allowed event publishes only after the configured popup duration ends.
    const secondPublishAt = new Date(firstPublishAt.getTime() + 5_000);
    await dispatchCommunityActivityPopups(secondPublishAt, fixtureDb);
    events = await fixtureDb.select().from(communityActivities).orderBy(communityActivities.createdAt);
    assert.deepEqual(events.map(({ popupStatus }) => popupStatus), ["published", "skipped", "published"]);
    assert.equal(events[2].popupPublishedAt?.toISOString(), secondPublishAt.toISOString());

    // A configured concurrency limit of two permits one additional active popup, but no third.
    await fixtureDb.delete(communityActivities);
    const concurrencySettings = await request(app).put(settingsPath)
      .set("x-test-user-id", "activity-e2e-admin")
      .send({
        publicEnabled: true,
        notificationsPerMinute: 3,
        enabledEventTypes: ["user_joined"],
        popupDurationSeconds: 5,
        minimumIntervalSeconds: 1,
        maxSimultaneousPopups: 2,
      })
      .expect(200);
    assert.equal(concurrencySettings.body.minimumIntervalSeconds, 1);
    assert.equal(concurrencySettings.body.maxSimultaneousPopups, 2);
    const reloadedConcurrencySettings = await request(app).get(settingsPath)
      .set("x-test-user-id", "activity-e2e-admin")
      .expect(200);
    assert.equal(reloadedConcurrencySettings.body.maxSimultaneousPopups, 2);
    const concurrencyStart = new Date(firstPublishAt.getTime() + 30_000);
    await fixtureDb.insert(communityActivities).values({
      eventType: "user_joined",
      createdAt: concurrencyStart,
    });
    await dispatchCommunityActivityPopups(concurrencyStart, fixtureDb);
    await fixtureDb.insert(communityActivities).values([
      { eventType: "user_joined", createdAt: new Date(concurrencyStart.getTime() + 100) },
      { eventType: "user_joined", createdAt: new Date(concurrencyStart.getTime() + 200) },
    ]);
    await dispatchCommunityActivityPopups(new Date(concurrencyStart.getTime() + 1_000), fixtureDb);
    events = await fixtureDb.select().from(communityActivities).orderBy(communityActivities.createdAt);
    assert.deepEqual(events.map(({ popupStatus }) => popupStatus), ["published", "published", "pending"]);
    await dispatchCommunityActivityPopups(new Date(concurrencyStart.getTime() + 2_000), fixtureDb);
    events = await fixtureDb.select().from(communityActivities).orderBy(communityActivities.createdAt);
    assert.deepEqual(events.map(({ popupStatus }) => popupStatus), ["published", "published", "pending"]);
    await dispatchCommunityActivityPopups(new Date(concurrencyStart.getTime() + 5_001), fixtureDb);
    events = await fixtureDb.select().from(communityActivities).orderBy(communityActivities.createdAt);
    assert.deepEqual(events.map(({ popupStatus }) => popupStatus), ["published", "published", "published"]);

    // The dispatcher honors the persisted minimum spacing value, not only its default.
    await fixtureDb.delete(communityActivities);
    const spacingSettings = await request(app).put(settingsPath)
      .set("x-test-user-id", "activity-e2e-admin")
      .send({
        publicEnabled: true,
        notificationsPerMinute: 3,
        enabledEventTypes: ["user_joined"],
        popupDurationSeconds: 5,
        minimumIntervalSeconds: 10,
        maxSimultaneousPopups: 1,
      })
      .expect(200);
    assert.equal(spacingSettings.body.minimumIntervalSeconds, 10);
    const reloadedSpacingSettings = await request(app).get(settingsPath)
      .set("x-test-user-id", "activity-e2e-admin")
      .expect(200);
    assert.equal(reloadedSpacingSettings.body.minimumIntervalSeconds, 10);
    const spacingStart = new Date(firstPublishAt.getTime() + 60_000);
    await fixtureDb.insert(communityActivities).values({
      eventType: "user_joined",
      createdAt: spacingStart,
    });
    await dispatchCommunityActivityPopups(spacingStart, fixtureDb);
    await fixtureDb.insert(communityActivities).values({
      eventType: "user_joined",
      createdAt: new Date(spacingStart.getTime() + 1_000),
    });
    await dispatchCommunityActivityPopups(new Date(spacingStart.getTime() + 9_000), fixtureDb);
    events = await fixtureDb.select().from(communityActivities).orderBy(communityActivities.createdAt);
    assert.equal(events[1].popupStatus, "pending");
    const spacingReleasedAt = new Date(spacingStart.getTime() + 10_000);
    await dispatchCommunityActivityPopups(spacingReleasedAt, fixtureDb);
    events = await fixtureDb.select().from(communityActivities).orderBy(communityActivities.createdAt);
    assert.equal(events[1].popupStatus, "published");
    assert.equal(events[1].popupPublishedAt?.toISOString(), spacingReleasedAt.toISOString());

    // A one-per-minute limit publishes one event and skips the excess rather than queueing it.
    const onePerMinute = await request(app).put(settingsPath)
      .set("x-test-user-id", "activity-e2e-admin")
      .send({
        publicEnabled: true,
        notificationsPerMinute: 1,
        enabledEventTypes: ["user_joined"],
        popupDurationSeconds: 5,
        minimumIntervalSeconds: 1,
        maxSimultaneousPopups: 1,
      })
      .expect(200);
    assert.equal(onePerMinute.body.notificationsPerMinute, 1);
    await fixtureDb.delete(communityActivities);
    const rateTestAt = new Date(firstPublishAt.getTime() + 120_000);
    await fixtureDb.insert(communityActivities).values([
      { eventType: "user_joined", createdAt: new Date(rateTestAt.getTime() - 3_000) },
      { eventType: "user_joined", createdAt: new Date(rateTestAt.getTime() - 2_000) },
      { eventType: "user_joined", createdAt: new Date(rateTestAt.getTime() - 1_000) },
    ]);
    await dispatchCommunityActivityPopups(rateTestAt, fixtureDb);
    events = await fixtureDb.select().from(communityActivities).orderBy(communityActivities.createdAt);
    assert.deepEqual(events.map(({ popupStatus }) => popupStatus), ["published", "skipped", "skipped"]);

    // The global off switch skips every pending popup, including enabled event types.
    await request(app).put(settingsPath)
      .set("x-test-user-id", "activity-e2e-admin")
      .send({
        publicEnabled: false,
        notificationsPerMinute: 3,
        enabledEventTypes: ["user_joined"],
        popupDurationSeconds: 5,
        minimumIntervalSeconds: 1,
        maxSimultaneousPopups: 1,
      })
      .expect(200);
    await fixtureDb.delete(communityActivities);
    const disabledAt = new Date(rateTestAt.getTime() + 60_000);
    await fixtureDb.insert(communityActivities).values([
      { eventType: "user_joined", createdAt: new Date(disabledAt.getTime() - 1_000) },
      { eventType: "user_joined", createdAt: disabledAt },
    ]);
    await dispatchCommunityActivityPopups(disabledAt, fixtureDb);
    events = await fixtureDb.select().from(communityActivities).orderBy(communityActivities.createdAt);
    assert.deepEqual(events.map(({ popupStatus }) => popupStatus), ["skipped", "skipped"]);
  } finally {
    await fixture.pool.end();
    await pool.query(`DROP SCHEMA IF EXISTS "${namespace}" CASCADE`);
  }
});
