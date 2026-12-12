import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import pino from "pino";
import pinoHttp from "pino-http";
import request from "supertest";
import type { ExpressRequestWithAuth } from "@clerk/express";
import { appUsers, createDatabase, pool } from "@workspace/db";
import { createRunningNewsRouter } from "../src/routes/running-news";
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

test("running news enforces Admin access, URL validation, activation, editing, ordering and deletion", async () => {
  const namespace = `running_news_${process.pid}_${randomUUID().replaceAll("-", "")}`;
  await pool.query(`CREATE SCHEMA "${namespace}"`);
  const fixture = createDatabase(process.env.DATABASE_URL!, {
    options: `-c search_path=${namespace}`,
    application_name: "running-news-e2e",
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
      CREATE TABLE running_news_items (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        title text NOT NULL,
        url text,
        is_active boolean NOT NULL DEFAULT true,
        display_order integer NOT NULL DEFAULT 0,
        created_by text NOT NULL REFERENCES app_users(clerk_user_id) ON DELETE RESTRICT,
        created_at timestamptz NOT NULL DEFAULT now(),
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
      { clerkUserId: "running-news-admin", role: "admin", status: "active" },
      { clerkUserId: "running-news-user", role: "user", status: "active" },
    ]);

    const app = express();
    app.use(pinoHttp({ logger: silentLogger }));
    app.use(express.json());
    app.use(testAuthMiddleware());
    app.use("/api", createRunningNewsRouter(fixtureDb));
    app.use(errorHandler);

    const path = "/api/admin/running-news";
    const publicPath = "/api/site/running-news";
    const adminHeader = { "x-test-user-id": "running-news-admin" };
    const userHeader = { "x-test-user-id": "running-news-user" };

    await request(app).get(path).expect(401);
    await request(app).get(path).set(userHeader).expect(403);
    await request(app).post(path).set(userHeader)
      .send({ title: "Not allowed", url: null, isActive: true }).expect(403);
    assert.deepEqual((await request(app).get(publicPath).expect(200)).body, { items: [] });

    await request(app).post(path).set(adminHeader)
      .send({ title: "Insecure URL", url: "http://example.com", isActive: true }).expect(400);
    await request(app).post(path).set(adminHeader)
      .send({ title: "Credential URL", url: "https://user:pass@example.com", isActive: true }).expect(400);

    const first = await request(app).post(path).set(adminHeader)
      .send({ title: "Company website", url: "https://example.com/about", isActive: true })
      .expect(201);
    const firstId = first.body.id as string;
    assert.equal(first.body.displayOrder, 0);
    const inactive = await request(app).post(path).set(adminHeader)
      .send({ title: "Scheduled announcement", url: null, isActive: false })
      .expect(201);
    const inactiveId = inactive.body.id as string;
    assert.equal(inactive.body.displayOrder, 1);

    const publicActive = await request(app).get(publicPath).expect(200);
    assert.deepEqual(publicActive.body.items.map((item: { title: string }) => item.title), ["Company website"]);
    const adminList = await request(app).get(path).set(adminHeader).expect(200);
    assert.equal(adminList.body.items.length, 2);
    assert.equal(adminList.body.items[1].isActive, false);

    await request(app).put(`${path}/order`).set(adminHeader)
      .send({ orderedNewsIds: [inactiveId] }).expect(400);
    const reordered = await request(app).put(`${path}/order`).set(adminHeader)
      .send({ orderedNewsIds: [inactiveId, firstId] }).expect(200);
    assert.deepEqual(reordered.body.items.map((item: { id: string }) => item.id), [inactiveId, firstId]);

    await request(app).put(`${path}/${inactiveId}`).set(adminHeader)
      .send({ title: "New project update", url: "https://example.org/news", isActive: true }).expect(200);
    const activeAfterEdit = await request(app).get(publicPath).expect(200);
    assert.deepEqual(activeAfterEdit.body.items.map((item: { title: string }) => item.title), [
      "New project update", "Company website",
    ]);

    await request(app).put(`${path}/${firstId}`).set(adminHeader)
      .send({ title: "Company website", url: null, isActive: false }).expect(200);
    const afterDeactivate = await request(app).get(publicPath).expect(200);
    assert.deepEqual(afterDeactivate.body.items.map((item: { title: string }) => item.title), ["New project update"]);

    await request(app).delete(`${path}/${firstId}`).set(userHeader).expect(403);
    await request(app).delete(`${path}/${firstId}`).set(adminHeader).expect(204);
    const afterDelete = await request(app).get(path).set(adminHeader).expect(200);
    assert.deepEqual(afterDelete.body.items.map((item: { id: string }) => item.id), [inactiveId]);

    const activities = await fixture.pool.query("SELECT action FROM admin_activity ORDER BY created_at");
    assert.deepEqual(activities.rows.map((row) => row.action).sort(), [
      "running_news_created",
      "running_news_created",
      "running_news_order_updated",
      "running_news_updated",
      "running_news_updated",
      "running_news_deleted",
    ].sort());
  } finally {
    await fixture.pool.end();
    await pool.query(`DROP SCHEMA "${namespace}" CASCADE`);
  }
});
