import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import express, { type RequestHandler } from "express";
import type { ExpressRequestWithAuth } from "@clerk/express";
import pino from "pino";
import pinoHttp from "pino-http";
import request from "supertest";
import { createDatabase, pool, appUsers } from "@workspace/db";
import { createOfficialInformationRouter, sanitizeOfficialInformationHtml, type OfficialInformationStorage } from "../src/routes/official-information";
import { HttpError, errorHandler } from "../src/middlewares/errors";

after(async () => { await pool.end(); });

class MemoryRoadmapStorage implements OfficialInformationStorage {
  readonly assets = new Map<string, Buffer>();
  lastPath: string | null = null;

  async createUpload() {
    this.lastPath = `/objects/projects/official-information/${randomUUID()}`;
    return { objectPath: this.lastPath, uploadURL: "https://storage.example.invalid/upload" };
  }

  async verifyPdf(objectPath: string, expectedSize: number): Promise<void> {
    const bytes = this.assets.get(objectPath);
    if (!bytes || bytes.length !== expectedSize || bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
      throw new HttpError(400, "INVALID_ROADMAP_PDF", "The uploaded file is not a verified PDF.");
    }
  }

  async delete(objectPath: string): Promise<void> {
    this.assets.delete(objectPath);
  }

  async open(objectPath: string) {
    const bytes = this.assets.get(objectPath);
    if (!bytes) throw new HttpError(503, "OBJECT_STORAGE_UNAVAILABLE", "The PDF is unavailable.");
    return { stream: Readable.from([bytes]), contentLength: String(bytes.length) };
  }
}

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

test("official information is Admin-managed, server-sanitized, versioned and publicly filtered", async () => {
  const namespace = `official_information_${process.pid}_${randomUUID().replaceAll("-", "")}`;
  await pool.query(`CREATE SCHEMA "${namespace}"`);
  const fixture = createDatabase(process.env.DATABASE_URL!, {
    options: `-c search_path=${namespace}`,
    application_name: "official-information-test",
  });
  const adminId = `official_information_admin_${randomUUID()}`;
  const userId = `official_information_user_${randomUUID()}`;
  const storage = new MemoryRoadmapStorage();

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
      CREATE TABLE official_information (LIKE public.official_information INCLUDING ALL);
      CREATE TABLE official_information_uploads (LIKE public.official_information_uploads INCLUDING ALL);
      INSERT INTO official_information (id) VALUES ('primary');
    `);
    await fixture.db.insert(appUsers).values([
      { clerkUserId: adminId, role: "admin" },
      { clerkUserId: userId, role: "user" },
    ]);

    const app = express();
    app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
    app.use(express.json({ limit: "1mb" }));
    app.use(authForTests());
    app.use("/api", createOfficialInformationRouter(fixture.db, storage));
    app.use(errorHandler);
    const admin = { "x-test-user-id": adminId };

    await request(app).get("/api/admin/official-information").expect(401);
    await request(app).get("/api/admin/official-information").set("x-test-user-id", userId).expect(403);
    await request(app).post("/api/admin/official-information/roadmap/uploads").set("x-test-user-id", userId)
      .send({ fileName: "roadmap.pdf", contentType: "application/pdf", size: 15 }).expect(403);
    assert.deepEqual((await request(app).get("/api/site/official-information").expect(200)).body, {
      roadmap: null, tokenDetails: null, airdropDetails: null,
    });

    const html = `<h2>ALC official details</h2><p><strong>Verified text</strong></p>
      <table><tbody><tr><td>Published</td></tr></tbody></table>
      <a href="https://airdroplaunchpad.com">Official site</a>
      <a href="javascript:alert(1)" onclick="alert(2)">unsafe</a><script>alert(3)</script>`;
    const publishedToken = (await request(app).patch("/api/admin/official-information/token-details")
      .set(admin).send({ html, isActive: true, expectedVersion: 1 }).expect(200)).body;
    assert.equal(publishedToken.version, 2);
    assert.match(publishedToken.tokenDetailsHtml, /<table>/);
    assert.equal(publishedToken.tokenDetailsHtml.includes("<script"), false);
    assert.equal(publishedToken.tokenDetailsHtml.includes("javascript:"), false);
    assert.equal(publishedToken.tokenDetailsHtml.includes("onclick"), false);
    assert.equal((await request(app).get("/api/site/official-information").expect(200)).body.tokenDetails.html, publishedToken.tokenDetailsHtml);

    const publishedAirdrop = (await request(app).patch("/api/admin/official-information/airdrop-details")
      .set(admin).send({
        html: "<h3>Airdrop details</h3><p>Admin-published content only.</p>",
        isActive: true, expectedVersion: publishedToken.version,
      }).expect(200)).body;
    assert.equal(publishedAirdrop.airdropDetailsIsActive, true);

    const hiddenToken = (await request(app).patch("/api/admin/official-information/token-details")
      .set(admin).send({
        html: publishedAirdrop.tokenDetailsHtml, isActive: false, expectedVersion: publishedAirdrop.version,
      }).expect(200)).body;
    assert.equal(hiddenToken.tokenDetailsIsActive, false);
    assert.equal((await request(app).get("/api/site/official-information").expect(200)).body.tokenDetails, null);
    await request(app).patch("/api/admin/official-information/airdrop-details").set(admin)
      .send({ html: "stale", isActive: true, expectedVersion: publishedAirdrop.version }).expect(409);

    const invalidUpload = await request(app).post("/api/admin/official-information/roadmap/uploads")
      .set(admin).send({ fileName: "roadmap.txt", contentType: "application/pdf", size: 15 }).expect(400);
    assert.equal(invalidUpload.body.error.code, "INVALID_ROADMAP_FILENAME");

    const pdf = Buffer.from("%PDF-1.7\nVerified roadmap test file\n%%EOF");
    const upload = (await request(app).post("/api/admin/official-information/roadmap/uploads")
      .set(admin).send({ fileName: "Airdrop-Roadmap.pdf", contentType: "application/pdf", size: pdf.length }).expect(201)).body;
    assert.match(upload.uploadURL, /^https:\/\//);
    assert.ok(storage.lastPath);
    const validPdfPath = storage.lastPath!;
    storage.assets.set(validPdfPath, pdf);
    const attached = (await request(app).post(`/api/admin/official-information/roadmap/uploads/${upload.uploadId}/complete`)
      .set(admin).send({
        title: "Airdrop Launchpad Roadmap",
        expectedVersion: hiddenToken.version,
      }).expect(200)).body;
    assert.equal(attached.roadmapFileName, "Airdrop-Roadmap.pdf");
    assert.equal(attached.roadmapIsActive, false, "new content remains hidden until Admin publishes it");
    assert.equal((await request(app).get("/api/site/official-information").expect(200)).body.roadmap, null);
    await request(app).get("/api/official-information/roadmap.pdf").expect(404);

    const invalidBytes = Buffer.from("not a PDF file");
    const invalidFileUpload = (await request(app).post("/api/admin/official-information/roadmap/uploads")
      .set(admin).send({ fileName: "invalid-roadmap.pdf", contentType: "application/pdf", size: invalidBytes.length }).expect(201)).body;
    assert.ok(storage.lastPath);
    storage.assets.set(storage.lastPath!, invalidBytes);
    await request(app).post(`/api/admin/official-information/roadmap/uploads/${invalidFileUpload.uploadId}/complete`)
      .set(admin).send({ title: "Invalid draft", expectedVersion: attached.version }).expect(400);

    const activeRoadmap = (await request(app).patch("/api/admin/official-information/roadmap")
      .set(admin).send({
        title: attached.roadmapTitle,
        isActive: true,
        expectedVersion: attached.version,
      }).expect(200)).body;
    const publicInfo = (await request(app).get("/api/site/official-information").expect(200)).body;
    assert.equal(publicInfo.roadmap.documentUrl, "/api/official-information/roadmap.pdf");
    assert.equal(publicInfo.tokenDetails, null);
    assert.equal(publicInfo.airdropDetails.html.includes("Admin-published content"), true);
    const pdfResponse = await request(app).get(publicInfo.roadmap.documentUrl).expect(200);
    assert.match(pdfResponse.headers["content-type"], /application\/pdf/);
    assert.match(pdfResponse.headers["content-disposition"], /^inline;/);
    assert.match(pdfResponse.headers["cache-control"], /no-store/);
    assert.equal(pdfResponse.body.toString("ascii"), pdf.toString("ascii"));
    const downloadResponse = await request(app).get(`${publicInfo.roadmap.documentUrl}?download=true`).expect(200);
    assert.match(downloadResponse.headers["content-disposition"], /^attachment;/);

    const adminPdf = await request(app).get("/api/admin/official-information/roadmap.pdf").expect(401);
    assert.equal(adminPdf.status, 401);
    await request(app).get("/api/admin/official-information/roadmap.pdf").set("x-test-user-id", userId).expect(403);
    await request(app).get("/api/admin/official-information/roadmap.pdf").set(admin).expect(200);

    const removed = (await request(app).delete("/api/admin/official-information/roadmap")
      .set(admin).send({ expectedVersion: activeRoadmap.version }).expect(200)).body;
    assert.equal(removed.roadmapFileName, null);
    assert.equal(removed.roadmapIsActive, false);
    await request(app).get("/api/official-information/roadmap.pdf").expect(404);
    assert.equal(storage.assets.has(validPdfPath), false, "removed private roadmap file is cleaned up");
    assert.equal(sanitizeOfficialInformationHtml('<p>safe</p><script>alert(1)</script>').includes("<script"), false);
  } finally {
    await fixture.pool.end();
    await pool.query(`DROP SCHEMA "${namespace}" CASCADE`);
  }
});
