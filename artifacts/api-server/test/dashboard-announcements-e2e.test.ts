import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import pino from "pino";
import pinoHttp from "pino-http";
import request from "supertest";
import type { ExpressRequestWithAuth } from "@clerk/express";
import { appUsers, createDatabase, pool } from "@workspace/db";
import { createAdminAnnouncementsRouter } from "../src/routes/admin-announcements";
import { createFooterSettingsRouter } from "../src/routes/footer-settings";
import { createNotificationsRouter } from "../src/routes/notifications";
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

test("Admin announcements publish, synchronize edits, preserve user reads, and delete inbox copies", async () => {
  const namespace = `dashboard_notice_${process.pid}_${randomUUID().replaceAll("-", "")}`;
  await pool.query(`CREATE SCHEMA "${namespace}"`);
  const fixture = createDatabase(process.env.DATABASE_URL!, {
    options: `-c search_path=${namespace}`,
    application_name: "dashboard-announcements-e2e",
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
      CREATE TABLE telegram_onboarding_settings (
        id text PRIMARY KEY,
        onboarding_enabled boolean NOT NULL DEFAULT false,
        telegram_verification_required boolean NOT NULL DEFAULT true,
        account_confirmation_required boolean NOT NULL DEFAULT true,
        existing_user_policy text NOT NULL DEFAULT 'grandfathered',
        existing_user_cutoff_at timestamptz NOT NULL DEFAULT now(),
        official_group_title text NOT NULL DEFAULT 'Airdrop Launchpad Official Telegram Group',
        official_group_url text NOT NULL DEFAULT '',
        official_group_chat_id text,
        bot_username text NOT NULL DEFAULT '',
        company_telegram_handle text NOT NULL DEFAULT '',
        qr_code_enabled boolean NOT NULL DEFAULT true,
        default_sponsor_user_id text,
        welcome_headline text NOT NULL DEFAULT 'Welcome to Airdrop Launchpad!',
        welcome_message text NOT NULL DEFAULT '',
        instructions text NOT NULL DEFAULT '',
        updated_by text,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE user_telegram_onboarding (
        clerk_user_id text PRIMARY KEY REFERENCES app_users(clerk_user_id) ON DELETE CASCADE,
        telegram_user_id text,
        telegram_username text,
        normalized_telegram_username text,
        telegram_first_name text,
        telegram_last_name text,
        telegram_verification_status text NOT NULL DEFAULT 'unverified',
        telegram_verified_at timestamptz,
        telegram_membership_checked_at timestamptz,
        telegram_membership_status text,
        account_confirmed_at timestamptz,
        referral_link_activated_at timestamptz,
        onboarding_completed_at timestamptz,
        grandfathered_at timestamptz,
        last_failure_reason text,
        verification_attempts_in_window integer NOT NULL DEFAULT 0,
        verification_window_started_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE dashboard_announcements (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        created_by text NOT NULL REFERENCES app_users(clerk_user_id) ON DELETE RESTRICT,
        subject text NOT NULL,
        body text NOT NULL,
        status text NOT NULL DEFAULT 'draft',
        published_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT dashboard_announcement_status_valid CHECK (status IN ('draft', 'published')),
        CONSTRAINT dashboard_announcement_subject_not_blank CHECK (length(trim(subject)) > 0),
        CONSTRAINT dashboard_announcement_body_not_blank CHECK (length(trim(body)) > 0)
      );
      CREATE TABLE in_app_notifications (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        clerk_user_id text NOT NULL REFERENCES app_users(clerk_user_id) ON DELETE CASCADE,
        campaign_id uuid,
        announcement_id uuid REFERENCES dashboard_announcements(id) ON DELETE CASCADE,
        subject text NOT NULL,
        body text NOT NULL,
        kind text NOT NULL,
        read_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT in_app_notification_kind_valid CHECK (kind IN ('service', 'marketing', 'announcement'))
      );
      CREATE UNIQUE INDEX in_app_notifications_announcement_recipient_unique
        ON in_app_notifications (announcement_id, clerk_user_id);
      CREATE TABLE footer_settings (
        id text PRIMARY KEY CHECK (id = 'primary'),
        social_links jsonb NOT NULL DEFAULT '[]'::jsonb,
        telegram_support_url text,
        telegram_channel_url text,
        telegram_group_url text,
        support_email text,
        footer_text text NOT NULL,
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
    `);

    const fixtureDb = fixture.db;
    await fixtureDb.insert(appUsers).values([
      { clerkUserId: "dashboard-notice-admin", role: "admin", status: "active" },
      { clerkUserId: "dashboard-notice-user", role: "user", status: "active" },
      { clerkUserId: "dashboard-notice-suspended", role: "user", status: "suspended" },
    ]);

    const app = express();
    app.use(pinoHttp({ logger: silentLogger }));
    app.use(express.json());
    app.use(testAuthMiddleware());
    app.use("/api", createAdminAnnouncementsRouter(fixtureDb));
    app.use("/api", createFooterSettingsRouter(fixtureDb));
    app.use("/api", createNotificationsRouter(fixtureDb));
    app.use(errorHandler);

    const adminHeader = { "x-test-user-id": "dashboard-notice-admin" };
    const userHeader = { "x-test-user-id": "dashboard-notice-user" };
    const announcementPath = "/api/admin/dashboard-announcements";

    await request(app).get(announcementPath).expect(401);
    await request(app).get(announcementPath).set(userHeader).expect(403);
    const created = await request(app).post(announcementPath)
      .set(adminHeader)
      .send({ subject: "Service update", body: "A new campaign section is available." })
      .expect(201);
    assert.equal(created.body.status, "draft");
    assert.equal(created.body.subject, "Service update");
    const announcementId = created.body.id as string;
    const draftList = await request(app).get(announcementPath).set(adminHeader).expect(200);
    assert.equal(draftList.body.items.length, 1);

    const inboxBeforePublish = await request(app).get("/api/notifications").set(userHeader).expect(200);
    assert.deepEqual(inboxBeforePublish.body, { items: [], unreadCount: 0 });

    const footerPayload = {
      socialLinks: [],
      telegramSupportUrl: null,
      telegramChannelUrl: "https://t.me/airdroplaunchpad_news",
      telegramGroupUrl: "https://telegram.me/airdroplaunchpad_chat",
      supportEmail: null,
      footerText: "Airdrop Launchpad",
    };
    await request(app).put("/api/admin/footer-settings").set(adminHeader).send(footerPayload).expect(200);
    const publicFooter = await request(app).get("/api/site/footer-settings").expect(200);
    assert.equal(publicFooter.body.telegramChannelUrl, footerPayload.telegramChannelUrl);
    assert.equal(publicFooter.body.telegramGroupUrl, footerPayload.telegramGroupUrl);
    await request(app).put("/api/admin/footer-settings").set(adminHeader).send({
      ...footerPayload,
      telegramGroupUrl: "https://t.me.evil.example/forged",
    }).expect(400);
    const unchangedFooter = await request(app).get("/api/site/footer-settings").expect(200);
    assert.equal(unchangedFooter.body.telegramGroupUrl, footerPayload.telegramGroupUrl);
    await request(app).put("/api/admin/footer-settings").set(adminHeader).send({
      ...footerPayload,
      telegramGroupUrl: null,
    }).expect(200);
    const removedGroup = await request(app).get("/api/site/footer-settings").expect(200);
    assert.equal(removedGroup.body.telegramGroupUrl, null);
    assert.equal(removedGroup.body.telegramChannelUrl, footerPayload.telegramChannelUrl);

    const published = await request(app).post(`${announcementPath}/${announcementId}/publish`)
      .set(adminHeader)
      .expect(200);
    assert.equal(published.body.status, "published");
    assert.ok(published.body.publishedAt);
    await request(app).post(`${announcementPath}/${announcementId}/publish`)
      .set(adminHeader)
      .expect(409);

    const inboxAfterPublish = await request(app).get("/api/notifications").set(userHeader).expect(200);
    assert.equal(inboxAfterPublish.body.unreadCount, 1);
    assert.equal(inboxAfterPublish.body.items[0].kind, "announcement");
    assert.equal(inboxAfterPublish.body.items[0].subject, "Service update");
    const notificationId = inboxAfterPublish.body.items[0].id as string;
    await request(app).post(`/api/notifications/${notificationId}/read`).set(adminHeader).expect(404);
    const marked = await request(app).post(`/api/notifications/${notificationId}/read`)
      .set(userHeader)
      .expect(200);
    const readAt = marked.body.readAt as string;
    const readInbox = await request(app).get("/api/notifications").set(userHeader).expect(200);
    assert.equal(readInbox.body.unreadCount, 0);
    assert.ok(readInbox.body.items[0].readAt);

    await request(app).put(`${announcementPath}/${announcementId}`)
      .set(adminHeader)
      .send({ subject: "Updated service update", body: "The new section is live." })
      .expect(200);
    const editedInbox = await request(app).get("/api/notifications").set(userHeader).expect(200);
    assert.equal(editedInbox.body.items[0].subject, "Updated service update");
    assert.equal(editedInbox.body.items[0].body, "The new section is live.");
    assert.equal(editedInbox.body.items[0].readAt, readAt);
    assert.equal(editedInbox.body.unreadCount, 0);

    await fixtureDb.insert(appUsers).values({ clerkUserId: "dashboard-notice-late-user", role: "user", status: "active" });
    const lateInbox = await request(app).get("/api/notifications")
      .set({ "x-test-user-id": "dashboard-notice-late-user" })
      .expect(200);
    assert.equal(lateInbox.body.items.length, 1);
    assert.equal(lateInbox.body.items[0].subject, "Updated service update");
    assert.equal(lateInbox.body.unreadCount, 1);

    const suspendedCopies = await fixture.pool.query(
      "SELECT count(*)::int AS total FROM in_app_notifications WHERE clerk_user_id = $1",
      ["dashboard-notice-suspended"],
    );
    assert.equal(suspendedCopies.rows[0]?.total, 0);

    await request(app).delete(`${announcementPath}/${announcementId}`).set(adminHeader).expect(204);
    const inboxAfterDelete = await request(app).get("/api/notifications").set(userHeader).expect(200);
    assert.deepEqual(inboxAfterDelete.body, { items: [], unreadCount: 0 });
    const lateInboxAfterDelete = await request(app).get("/api/notifications")
      .set({ "x-test-user-id": "dashboard-notice-late-user" })
      .expect(200);
    assert.deepEqual(lateInboxAfterDelete.body, { items: [], unreadCount: 0 });
  } finally {
    await fixture.pool.end();
    await pool.query(`DROP SCHEMA "${namespace}" CASCADE`);
  }
});
