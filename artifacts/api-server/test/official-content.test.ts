import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import type { ExpressRequestWithAuth } from "@clerk/express";
import pino from "pino";
import pinoHttp from "pino-http";
import request from "supertest";
import { createDatabase, pool } from "@workspace/db";
import { createOfficialContentRouter } from "../src/routes/official-content";
import { errorHandler } from "../src/middlewares/errors";

after(async () => { await pool.end(); });

function authForTests(): RequestHandler {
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

test("official accounts and FAQs are Admin-managed, ordered, public-filtered and version-checked", async () => {
  const namespace = `official_content_${process.pid}_${randomUUID().replaceAll("-", "")}`;
  await pool.query(`CREATE SCHEMA "${namespace}"`);
  const fixture = createDatabase(process.env.DATABASE_URL!, {
    options: `-c search_path=${namespace}`,
    application_name: "official-content-test",
  });
  const adminId = `admin_${randomUUID()}`;
  const userId = `user_${randomUUID()}`;

  try {
    await fixture.pool.query(`
      CREATE TABLE app_users (
        clerk_user_id text PRIMARY KEY, internal_user_id uuid NOT NULL DEFAULT gen_random_uuid(), email text, normalized_email text,
        password_hash text,
        email_verified_at timestamptz, country_name text, country_code text,
        marketing_subscribed boolean NOT NULL DEFAULT false,
        marketing_subscribed_at timestamptz, role text NOT NULL DEFAULT 'user',
        project_desk_access boolean NOT NULL DEFAULT false,
        status text NOT NULL DEFAULT 'active', created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE official_social_accounts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), platform text NOT NULL,
        account_name text NOT NULL, url text NOT NULL, icon_key text, icon_path text,
        active boolean NOT NULL DEFAULT true, sort_order integer NOT NULL DEFAULT 0,
        version integer NOT NULL DEFAULT 1, updated_by text,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE public_faqs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seed_key text, question text NOT NULL,
        answer text NOT NULL, category text NOT NULL DEFAULT 'General',
        active boolean NOT NULL DEFAULT true, sort_order integer NOT NULL DEFAULT 0,
        version integer NOT NULL DEFAULT 1, updated_by text,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE admin_activity (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_user_id text,
        action text NOT NULL, target_id text, created_at timestamptz NOT NULL DEFAULT now()
      );
      INSERT INTO app_users (clerk_user_id, role) VALUES ('${adminId}', 'admin'), ('${userId}', 'user');
    `);
    const app = express();
    app.use(express.json());
    app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
    app.use(authForTests());
    app.use("/api", createOfficialContentRouter(fixture.db));
    app.use(errorHandler);
    const admin = { "x-test-user-id": adminId };

    await request(app).get("/api/admin/faqs").expect(401);
    await request(app).get("/api/admin/faqs").set({ "x-test-user-id": userId }).expect(403);
    const faqInput = { question: "How do I verify?", answer: "Use the official site.", category: "Safety", active: true, sortOrder: 0 };
    const faq = (await request(app).post("/api/admin/faqs").set(admin).send(faqInput).expect(201)).body;
    assert.equal(faq.question, faqInput.question);
    assert.equal((await request(app).get("/api/site/faqs").expect(200)).body.items.length, 1);
    const hiddenFaq = (await request(app).patch(`/api/admin/faqs/${faq.id}`).set(admin)
      .send({ ...faqInput, active: false, expectedVersion: faq.version }).expect(200)).body;
    assert.equal(hiddenFaq.version, faq.version + 1);
    assert.equal((await request(app).get("/api/site/faqs").expect(200)).body.items.length, 0);
    await request(app).patch(`/api/admin/faqs/${faq.id}`).set(admin)
      .send({ ...faqInput, expectedVersion: faq.version }).expect(409);
    const secondFaq = (await request(app).post("/api/admin/faqs").set(admin)
      .send({ ...faqInput, question: "Second question", sortOrder: 1 }).expect(201)).body;
    const faqOrder = (await request(app).put("/api/admin/faqs/order").set(admin).send({
      items: [{ id: secondFaq.id, sortOrder: 0 }, { id: faq.id, sortOrder: 1 }],
    }).expect(200)).body.items;
    assert.deepEqual(faqOrder.map((item: { id: string }) => item.id), [secondFaq.id, faq.id]);
    await request(app).delete(`/api/admin/faqs/${faq.id}`).set(admin).expect(200);

    await request(app).post("/api/admin/official-social-accounts").set(admin).send({
      platform: "X", accountName: "Launchpad on X", url: "http://x.com/launchpad",
      iconKey: "x", iconPath: null, active: true, sortOrder: 0,
    }).expect(400);
    const account = (await request(app).post("/api/admin/official-social-accounts").set(admin).send({
      platform: "X", accountName: "Launchpad on X", url: "https://x.com/launchpad",
      iconKey: "x", iconPath: null, active: true, sortOrder: 0,
    }).expect(201)).body;
    const secondAccount = (await request(app).post("/api/admin/official-social-accounts").set(admin).send({
      platform: "Community", accountName: "Launchpad Community", url: "https://example.org/community",
      iconKey: "globe", iconPath: null, active: true, sortOrder: 1,
    }).expect(201)).body;
    const reordered = (await request(app).put("/api/admin/official-social-accounts/order").set(admin).send({
      items: [{ id: secondAccount.id, sortOrder: 0 }, { id: account.id, sortOrder: 1 }],
    }).expect(200)).body.items;
    assert.deepEqual(reordered.map((item: { id: string }) => item.id), [secondAccount.id, account.id]);
    const publicAccounts = (await request(app).get("/api/site/official-social-accounts").expect(200)).body.items;
    assert.deepEqual(publicAccounts.map((item: { id: string }) => item.id), [secondAccount.id, account.id]);
    const disabled = (await request(app).patch(`/api/admin/official-social-accounts/${account.id}`).set(admin).send({
      platform: account.platform, accountName: account.accountName, url: account.url,
      iconKey: account.iconKey, iconPath: null, active: false, sortOrder: 1, expectedVersion: account.version + 1,
    }).expect(200)).body;
    assert.equal(disabled.active, false);
    assert.deepEqual((await request(app).get("/api/site/official-social-accounts").expect(200)).body.items.map((item: { id: string }) => item.id), [secondAccount.id]);
    await request(app).delete(`/api/admin/official-social-accounts/${account.id}`).set(admin).expect(200);
  } finally {
    await fixture.pool.end();
    await pool.query(`DROP SCHEMA "${namespace}" CASCADE`);
  }
});
