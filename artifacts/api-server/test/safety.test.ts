import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import type { ExpressRequestWithAuth } from "@clerk/express";
import pino from "pino";
import pinoHttp from "pino-http";
import request from "supertest";
import { createDatabase, pool } from "@workspace/db";
import { createSafetyGuideRouter } from "../src/routes/safety-guide";
import { createSafetyReportsRouter } from "../src/routes/safety-reports";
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

async function withSafetyDatabase(run: (database: ReturnType<typeof createDatabase>["db"], ids: { adminId: string; userId: string }) => Promise<void>) {
  const namespace = `safety_${process.pid}_${randomUUID().replaceAll("-", "")}`;
  await pool.query(`CREATE SCHEMA "${namespace}"`);
  const fixture = createDatabase(process.env.DATABASE_URL!, {
    options: `-c search_path=${namespace}`,
    application_name: "safety-feature-test",
  });
  const ids = { adminId: `admin_${randomUUID()}`, userId: `user_${randomUUID()}` };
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
      CREATE TABLE admin_activity (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_user_id text,
        action text NOT NULL, target_id text, created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE public_faqs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seed_key text, question text NOT NULL,
        answer text NOT NULL, category text NOT NULL DEFAULT 'General',
        active boolean NOT NULL DEFAULT true, sort_order integer NOT NULL DEFAULT 0,
        version integer NOT NULL DEFAULT 1, updated_by text,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE safety_guide_revisions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seed_key text UNIQUE,
        title text NOT NULL, meta_description text NOT NULL, status text NOT NULL,
        version integer NOT NULL DEFAULT 1, created_by text,
        published_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE safety_guide_state (
        id text PRIMARY KEY, draft_revision_id uuid REFERENCES safety_guide_revisions(id),
        published_revision_id uuid REFERENCES safety_guide_revisions(id),
        version integer NOT NULL DEFAULT 1, updated_by text,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE safety_guide_sections (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), revision_id uuid NOT NULL REFERENCES safety_guide_revisions(id) ON DELETE CASCADE,
        seed_key text, heading text NOT NULL, body text NOT NULL, icon_key text, icon_path text,
        image_path text, image_alt text, active boolean NOT NULL DEFAULT true,
        sort_order integer NOT NULL DEFAULT 0, version integer NOT NULL DEFAULT 1,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (revision_id, seed_key)
      );
      CREATE TABLE safety_guide_warnings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), revision_id uuid NOT NULL REFERENCES safety_guide_revisions(id) ON DELETE CASCADE,
        seed_key text, title text NOT NULL, body text NOT NULL, severity text NOT NULL DEFAULT 'warning',
        active boolean NOT NULL DEFAULT true, sort_order integer NOT NULL DEFAULT 0,
        version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (revision_id, seed_key)
      );
      CREATE TABLE safety_guide_faqs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), revision_id uuid NOT NULL REFERENCES safety_guide_revisions(id) ON DELETE CASCADE,
        faq_id uuid NOT NULL REFERENCES public_faqs(id) ON DELETE CASCADE,
        sort_order integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (revision_id, faq_id)
      );
      CREATE TABLE safety_reports (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reference text NOT NULL UNIQUE,
        reporter_user_id text NOT NULL REFERENCES app_users(clerk_user_id) ON DELETE CASCADE,
        category text NOT NULL, name text NOT NULL, suspicious_url text, description text NOT NULL,
        status text NOT NULL DEFAULT 'submitted', submission_key uuid NOT NULL, fingerprint text NOT NULL,
        version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (reporter_user_id, submission_key)
      );
      CREATE TABLE safety_report_uploads (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        reporter_user_id text NOT NULL REFERENCES app_users(clerk_user_id) ON DELETE CASCADE,
        object_path text NOT NULL UNIQUE, content_type text NOT NULL, size integer NOT NULL,
        report_id uuid UNIQUE REFERENCES safety_reports(id) ON DELETE CASCADE,
        final_object_path text, final_content_type text, final_size integer,
        created_at timestamptz NOT NULL DEFAULT now(), attached_at timestamptz
      );
      CREATE TABLE safety_report_notes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        report_id uuid NOT NULL REFERENCES safety_reports(id) ON DELETE CASCADE,
        author_user_id text NOT NULL REFERENCES app_users(clerk_user_id),
        body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE safety_report_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), report_id uuid NOT NULL,
        actor_user_id text, action text NOT NULL, from_status text, to_status text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      INSERT INTO app_users (clerk_user_id, email, role)
        VALUES ('${ids.adminId}', 'admin@example.test', 'admin'), ('${ids.userId}', 'user@example.test', 'user');
    `);
    await run(fixture.db, ids);
  } finally {
    await fixture.pool.end();
    await pool.query(`DROP SCHEMA "${namespace}" CASCADE`);
  }
}

function testApp(database: ReturnType<typeof createDatabase>["db"]) {
  const app = express();
  app.use(express.json());
  app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
  app.use(authForTests());
  app.use("/api", createSafetyGuideRouter(database));
  app.use("/api", createSafetyReportsRouter(database));
  app.use(errorHandler);
  return app;
}

test("safety guide is public only when published and Admin draft operations are version checked", async () => {
  await withSafetyDatabase(async (database, { adminId, userId }) => {
    const app = testApp(database);
    const admin = { "x-test-user-id": adminId };
    const user = { "x-test-user-id": userId };
    const [published] = await database.insert((await import("@workspace/db")).safetyGuideRevisions).values({
      title: "Stay Safe – Test", metaDescription: "Test safety guide.", status: "published", publishedAt: new Date(),
    }).returning();
    const [draft] = await database.insert((await import("@workspace/db")).safetyGuideRevisions).values({
      title: "Stay Safe – Test", metaDescription: "Test safety guide.", status: "draft",
    }).returning();
    const schema = await import("@workspace/db");
    await database.insert(schema.safetyGuideState).values({
      id: "primary", draftRevisionId: draft.id, publishedRevisionId: published.id,
    });
    const [publishedSection] = await database.insert(schema.safetyGuideSections).values({
      revisionId: published.id, heading: "Published topic", body: "Published-only text", iconKey: "shield-check",
    }).returning();
    await database.insert(schema.safetyGuideSections).values({
      revisionId: draft.id, heading: "Draft topic", body: "Private draft text", iconKey: "wallet",
    });
    const [faq] = await database.insert(schema.publicFaqs).values({
      question: "How can I stay safe?", answer: "Verify the real domain.", category: "Safety", active: true,
    }).returning();
    await database.insert(schema.safetyGuideFaqs).values({ revisionId: draft.id, faqId: faq.id });

    await request(app).get("/api/admin/safety-guide/draft").expect(401);
    await request(app).get("/api/admin/safety-guide/draft").set(user).expect(403);
    const publicGuide = (await request(app).get("/api/site/safety-guide").expect(200)).body;
    assert.equal(publicGuide.isPublished, true);
    assert.equal(publicGuide.sections[0].body, "Published-only text");
    assert.equal(JSON.stringify(publicGuide).includes("Private draft text"), false);
    const draftView = (await request(app).get("/api/admin/safety-guide/draft").set(admin).expect(200)).body;
    assert.equal(draftView.sections[0].body, "Private draft text");

    const metadata = (await request(app).patch("/api/admin/safety-guide/draft").set(admin).send({
      title: "Updated safety guide", metaDescription: "Updated searchable safety description.", expectedVersion: 1,
    }).expect(200)).body;
    assert.equal(metadata.draftVersion, 2);
    await request(app).patch("/api/admin/safety-guide/draft").set(admin).send({
      title: "Stale write", metaDescription: "This must not overwrite the current draft.", expectedVersion: 1,
    }).expect(409);

    const section = (await request(app).post("/api/admin/safety-guide/draft/sections").set(admin).send({
      heading: "Wallet safety", body: "Never share wallet secrets.", iconKey: "key-round",
      iconPath: null, imagePath: null, imageAlt: null, active: true, sortOrder: 1,
    }).expect(201)).body;
    await request(app).patch(`/api/admin/safety-guide/draft/sections/${section.id}`).set(admin).send({
      heading: section.heading, body: "Updated wallet guidance.", iconKey: "key-round",
      iconPath: null, imagePath: null, imageAlt: null, active: true, sortOrder: 1, expectedVersion: section.version,
    }).expect(200);
    await request(app).patch(`/api/admin/safety-guide/draft/sections/${section.id}`).set(admin).send({
      heading: section.heading, body: "A stale edit.", iconKey: "key-round",
      iconPath: null, imagePath: null, imageAlt: null, active: true, sortOrder: 1, expectedVersion: section.version,
    }).expect(409);
    await request(app).post("/api/admin/safety-guide/draft/warnings").set(admin).send({
      title: "Never share recovery phrases", body: "Support will never request wallet secrets.",
      severity: "critical", active: true, sortOrder: 0,
    }).expect(201);
    await request(app).put("/api/admin/safety-guide/draft/faqs").set(admin).send({
      items: [{ faqId: faq.id, sortOrder: 0 }],
    }).expect(200);

    const latest = (await request(app).get("/api/admin/safety-guide/draft").set(admin).expect(200)).body;
    const publishedResult = (await request(app).post("/api/admin/safety-guide/publish").set(admin).send({
      expectedVersion: latest.draftVersion,
    }).expect(200)).body;
    assert.equal(publishedResult.isPublished, true);
    assert.equal((await request(app).get("/api/site/safety-guide").expect(200)).body.title, "Updated safety guide");

    await request(app).patch("/api/admin/safety-guide/draft").set(admin).send({
      title: "Private unpublished change", metaDescription: "This must not leak publicly.", expectedVersion: publishedResult.draftVersion,
    }).expect(200);
    assert.equal((await request(app).get("/api/site/safety-guide").expect(200)).body.title, "Updated safety guide");
    const lastDraft = (await request(app).get("/api/admin/safety-guide/draft").set(admin).expect(200)).body;
    await request(app).post("/api/admin/safety-guide/unpublish").set(admin).send({
      expectedVersion: lastDraft.draftVersion,
    }).expect(200);
    await request(app).get("/api/site/safety-guide").expect(404);

    await database.delete(schema.safetyGuideSections).where((await import("drizzle-orm")).eq(schema.safetyGuideSections.id, publishedSection.id));
  });
});

test("safety reports require a signed-in user and keep review, notes and deletion private", async () => {
  await withSafetyDatabase(async (database, { adminId, userId }) => {
    const app = testApp(database);
    const admin = { "x-test-user-id": adminId };
    const user = { "x-test-user-id": userId };
    const key = randomUUID();
    const reportInput = {
      submissionKey: key,
      category: "phishing_website",
      name: "Suspicious claim site",
      suspiciousUrl: "https://example.test/claim",
      description: "The link imitates the campaign claim page.",
      uploadId: null,
    };
    await request(app).post("/api/safety-reports").send(reportInput).expect(401);
    await request(app).get("/api/admin/safety-reports").set(user).expect(403);
    await request(app).post("/api/safety-reports").set(user).send({ ...reportInput, suspiciousUrl: "javascript:alert(1)" }).expect(400);

    const first = (await request(app).post("/api/safety-reports").set(user).send(reportInput).expect(201)).body;
    assert.equal(first.duplicate, false);
    const retry = (await request(app).post("/api/safety-reports").set(user).send(reportInput).expect(201)).body;
    assert.equal(retry.id, first.id);
    assert.equal(retry.duplicate, true);
    const duplicate = (await request(app).post("/api/safety-reports").set(user).send({ ...reportInput, submissionKey: randomUUID() }).expect(201)).body;
    assert.equal(duplicate.id, first.id);
    assert.equal(duplicate.duplicate, true);
    await request(app).post("/api/safety-reports").set(user).send({
      ...reportInput, submissionKey: key, description: "Different content with a reused retry key.",
    }).expect(409);

    const adminQueue = (await request(app).get("/api/admin/safety-reports").set(admin).expect(200)).body;
    assert.equal(adminQueue.total, 1);
    assert.equal(adminQueue.items[0].reference, first.reference);
    const report = (await request(app).get(`/api/admin/safety-reports/${first.id}`).set(admin).expect(200)).body;
    assert.equal(report.description, reportInput.description);
    assert.equal(report.evidence, null);
    await request(app).get(`/api/admin/safety-reports/${first.id}`).set(user).expect(403);

    const reviewed = (await request(app).patch(`/api/admin/safety-reports/${first.id}`).set(admin).send({
      status: "under_review", expectedVersion: report.version,
    }).expect(200)).body;
    assert.equal(reviewed.status, "under_review");
    await request(app).patch(`/api/admin/safety-reports/${first.id}`).set(admin).send({
      status: "resolved", expectedVersion: report.version,
    }).expect(409);
    const note = (await request(app).post(`/api/admin/safety-reports/${first.id}/notes`).set(admin).send({
      body: "Reviewed the listed domain; keep this note internal.",
    }).expect(201)).body;
    assert.equal(note.body, "Reviewed the listed domain; keep this note internal.");
    assert.equal((await request(app).get(`/api/admin/safety-reports/${first.id}`).set(admin).expect(200)).body.notes.length, 1);

    await request(app).delete(`/api/admin/safety-reports/${first.id}`).set(admin).send({
      expectedVersion: reviewed.version, confirmationReference: "not-the-reference",
    }).expect(409);
    await request(app).delete(`/api/admin/safety-reports/${first.id}`).set(admin).send({
      expectedVersion: reviewed.version, confirmationReference: first.reference,
    }).expect(200, { deleted: true });
    await request(app).get(`/api/admin/safety-reports/${first.id}`).set(admin).expect(404);
    const schema = await import("@workspace/db");
    const events = await database.select().from(schema.safetyReportEvents).where((await import("drizzle-orm")).eq(schema.safetyReportEvents.reportId, first.id));
    assert.deepEqual(events.map((event) => event.action), ["submitted", "status_changed", "internal_note_added", "deleted"]);
  });
});
