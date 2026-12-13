import { test } from "node:test";
import assert from "node:assert/strict";
import { Writable } from "node:stream";
import pino from "pino";
import request from "supertest";
import { createApp } from "../src/app";
import { readConfig } from "../src/lib/config";
import { evaluateReadiness } from "../src/lib/readiness";
import { renderApiDocumentation, type ApiDocument } from "../src/lib/api-documentation";
import { errorHandler, notFound } from "../src/middlewares/errors";
import express from "express";
import { FOUNDATION_SCHEMA_VERSION } from "@workspace/db";
import { isValidFooterEmail, isValidFooterSocialUrl, isValidTelegramSupportUrl } from "../src/lib/footer-settings";

const testEnvironment = {
  APP_ENV: "development", NODE_ENV: "test", PORT: "8080",
  DATABASE_URL: "postgresql://localhost/foundation_unit_fixture",
};
const config = readConfig(testEnvironment);
const document: ApiDocument = {
  info: { title: "Api", version: "0.1.0", description: "Foundation API" },
  paths: { "/health/live": { get: { summary: "Liveness", responses: { "200": {} } } } },
};
const healthy = { connected: true, schemaVersion: FOUNDATION_SCHEMA_VERSION, databaseEnvironment: "development" };
const silent = pino({ level: "silent" });
const app = createApp({
  config, probe: async () => evaluateReadiness("development", healthy),
  openApiDocument: document, requestLogger: silent,
});

test("requires an explicit application environment", () => {
  assert.throws(() => readConfig({ ...testEnvironment, APP_ENV: undefined }), /APP_ENV/);
});
test("rejects unknown application environments", () => {
  assert.throws(() => readConfig({ ...testEnvironment, APP_ENV: "other" }), /APP_ENV/);
});
test("rejects production processes using development configuration", () => {
  assert.throws(() => readConfig({ ...testEnvironment, NODE_ENV: "production" }), /Production builds/);
});
test("requires production-mode runtime for staging", () => {
  assert.throws(() => readConfig({ ...testEnvironment, APP_ENV: "staging" }), /NODE_ENV/);
});
test("accepts isolated staging and production configurations", () => {
  for (const environment of ["staging", "production"]) {
    assert.equal(readConfig({ ...testEnvironment, NODE_ENV: "production", APP_ENV: environment }).environment, environment);
  }
});
test("validates integer ports and bounds", () => {
  for (const port of ["", "0", "-1", "65536", "3.5", "abc"]) {
    assert.throws(() => readConfig({ ...testEnvironment, PORT: port }), /PORT/);
  }
});
test("requires a PostgreSQL URL without leaking an invalid value", () => {
  const invalid = "https://example.invalid/private-fixture";
  assert.throws(() => readConfig({ ...testEnvironment, DATABASE_URL: invalid }), (error: Error) =>
    error.message.includes("PostgreSQL") && !error.message.includes(invalid));
  assert.throws(() => readConfig({ ...testEnvironment, DATABASE_URL: undefined }), /required/);
});
test("validates exact CORS origins and HTTPS outside development", () => {
  assert.throws(() => readConfig({ ...testEnvironment, ALLOWED_ORIGINS: "*" }), /ALLOWED_ORIGINS/);
  assert.throws(() => readConfig({ ...testEnvironment, ALLOWED_ORIGINS: "https://example.invalid/path" }), /ALLOWED_ORIGINS/);
  assert.throws(() => readConfig({
    ...testEnvironment, APP_ENV: "production", NODE_ENV: "production", ALLOWED_ORIGINS: "http://example.invalid",
  }), /HTTPS/);
});
test("healthy installation passes all four checks", () => {
  const result = evaluateReadiness("development", healthy);
  assert.equal(result.status, "ready");
  assert.equal(result.checks.length, 4);
  assert.ok(result.checks.every((check) => check.status === "passed"));
});
test("database outage never reports readiness", () => {
  const result = evaluateReadiness("development", { connected: false, schemaVersion: null, databaseEnvironment: null });
  assert.equal(result.status, "not_ready");
  assert.equal(result.checks.find((check) => check.id === "database")?.status, "failed");
});
test("missing installation and incompatible schema versions fail closed", () => {
  for (const schemaVersion of [null, 0, 1, FOUNDATION_SCHEMA_VERSION - 1]) {
    const result = evaluateReadiness("development", { ...healthy, schemaVersion });
    assert.equal(result.status, "not_ready");
    assert.equal(result.checks.find((check) => check.id === "migrations")?.status, "failed");
  }
});
test("cross-environment database bindings fail closed", () => {
  for (const environment of ["staging", "production"] as const) {
    const result = evaluateReadiness(environment, healthy);
    assert.equal(result.status, "not_ready");
    assert.equal(result.checks.find((check) => check.id === "isolation")?.status, "failed");
  }
});
test("matching staging and production bindings pass evaluation", () => {
  for (const environment of ["staging", "production"] as const) {
    assert.equal(evaluateReadiness(environment, { ...healthy, databaseEnvironment: environment }).status, "ready");
  }
});
test("draining process fails readiness", () => {
  assert.equal(evaluateReadiness("development", healthy, true).status, "not_ready");
});
test("legacy health and liveness are compatible", async () => {
  for (const path of ["/api/healthz", "/api/health/live"]) {
    const response = await request(app).get(path).expect(200);
    assert.deepEqual(response.body, { status: "ok" });
  }
});
test("healthy readiness and foundation summary match contracts", async () => {
  for (const path of ["/api/health/ready", "/api/foundation"]) {
    const response = await request(app).get(path).expect(200);
    assert.equal(response.body.status, "ready");
    assert.equal(response.body.documentationUrl, "/api/docs");
    assert.ok(!Number.isNaN(Date.parse(response.body.checkedAt)));
  }
});
test("public blockchain catalog lists 15 distinct networks without claiming readiness", async () => {
  const response = await request(app).get("/api/blockchain/networks").expect(200);
  assert.equal(response.body.items.length, 15);
  assert.equal(new Set(response.body.items.map((network: { id: string }) => network.id)).size, 15);
  assert.ok(response.body.items.every((network: { integrationStatus: string }) => network.integrationStatus === "configuration_required"));
  assert.ok(response.body.items.every((network: Record<string, unknown>) => !("rpcUrl" in network) && !("contractAddress" in network)));
});
test("panel access endpoint rejects an unauthenticated browser session", async () => {
  const response = await request(app).post("/api/auth/panel-access").send({ panel: "user" }).expect(401);
  assert.equal(response.body.error.code, "AUTHENTICATION_REQUIRED");
  assert.equal(response.body.error.requestId, response.headers["x-request-id"]);
});
test("account, inbox, and administrator email endpoints require an authenticated session", async () => {
  for (const path of [
    "/api/account/profile",
    "/api/account/wallets",
    "/api/account/referrals",
    "/api/notifications",
    "/api/admin/activity",
    "/api/admin/email/status",
    "/api/admin/email/settings",
    "/api/admin/email/recipients",
    "/api/admin/email/campaigns",
    "/api/admin/overview",
    "/api/admin/reports/campaigns",
    "/api/admin/users",
    "/api/admin/campaign-order",
    "/api/admin/footer-settings",
    "/api/support/conversations",
  ]) {
    const response = await request(app).get(path).expect(401);
    assert.equal(response.body.error.code, "AUTHENTICATION_REQUIRED");
  }
  for (const [method, path] of [
    ["put", "/api/account/wallets/ethereum"],
    ["post", "/api/account/wallets/ethereum/change-otp"],
    ["post", "/api/account/wallets/ethereum/change-otp/verify"],
  ] as const) {
    const response = await request(app)[method](path).send({ address: "0x000000000000000000000000000000000000dead", code: "123456" }).expect(401);
    assert.equal(response.body.error.code, "AUTHENTICATION_REQUIRED");
  }
});
test("Project Desk and Admin project-management endpoints require an authenticated session", async () => {
  const projectId = "00000000-0000-4000-8000-000000000000";
  const campaignId = "00000000-0000-4000-8000-000000000001";
  const taskId = "00000000-0000-4000-8000-000000000002";
  const protectedRoutes: Array<["get" | "post" | "patch" | "put" | "delete", string]> = [
    ["get", "/api/project-desk/owner-access"],
    ["get", "/api/project-desk/projects"],
    ["post", "/api/project-desk/projects"],
    ["get", `/api/project-desk/projects/${projectId}/campaigns`],
    ["get", `/api/project-desk/campaigns/${campaignId}/funding`],
    ["get", `/api/project-desk/campaigns/${campaignId}/task-progress`],
    ["get", `/api/project-desk/campaigns/${campaignId}/claim-status`],
    ["post", `/api/project-desk/campaigns/${campaignId}/tasks/${taskId}/completion`],
    ["get", "/api/admin/project-desk/owner-requests"],
    ["get", "/api/admin/project-desk/projects"],
    ["get", "/api/admin/project-desk/campaigns"],
    ["patch", "/api/admin/users/member-1/status"],
    ["patch", "/api/admin/users/member-1/role"],
    ["put", "/api/admin/campaign-order"],
    ["put", "/api/admin/footer-settings"],
    ["post", "/api/support/conversations"],
    ["get", `/api/support/conversations/${campaignId}/messages`],
    ["post", `/api/support/conversations/${campaignId}/messages`],
    ["patch", `/api/admin/support/conversations/${campaignId}/status`],
    ["patch", `/api/admin/project-desk/projects/${projectId}/management`],
    ["delete", `/api/admin/project-desk/projects/${projectId}/management`],
    ["get", "/api/admin/official-campaign"],
    ["put", "/api/admin/official-campaign"],
    ["patch", "/api/admin/official-campaign/controls"],
    ["post", "/api/admin/official-campaign/announcements"],
    ["patch", `/api/admin/official-campaign/announcements/${taskId}`],
  ];
  for (const [method, path] of protectedRoutes) {
    const response = method === "get"
      ? await request(app).get(path).expect(401)
      : method === "post"
        ? await request(app).post(path).send({}).expect(401)
        : method === "put"
          ? await request(app).put(path).send({}).expect(401)
          : method === "delete"
            ? await request(app).delete(path).expect(401)
            : await request(app).patch(path).send({}).expect(401);
    assert.equal(response.body.error.code, "AUTHENTICATION_REQUIRED");
  }
});
test("approved public project listing route is available without an account", async () => {
  const response = await request(app).get("/api/projects");
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.ok(Array.isArray(response.body.items));
  const officialCampaign = await request(app).get("/api/official-campaign").expect(200);
  assert.equal(officialCampaign.body.name, "Airdrop Launchpad");
  assert.equal(officialCampaign.body.tokenSymbol, "ALC");
  assert.ok(["unconfigured", "active", "upcoming", "completed", "paused"].includes(officialCampaign.body.status));
});
test("public signup email OTP endpoints validate input before any delivery work", async () => {
  await request(app).post("/api/auth/signup-email-otp").send({ email: "not-an-email" }).expect(400);
  await request(app).post("/api/auth/signup-email-otp/verify")
    .send({ email: "person@example.org", code: "wrong" }).expect(400);
});
test("unhealthy readiness is 503 while the public summary explicitly reports degradation", async () => {
  const degraded = createApp({
    config, probe: async () => evaluateReadiness("development", { connected: false, schemaVersion: null, databaseEnvironment: null }),
    openApiDocument: document, requestLogger: silent,
  });
  assert.equal((await request(degraded).get("/api/health/ready").expect(503)).body.status, "not_ready");
  assert.equal((await request(degraded).get("/api/foundation").expect(200)).body.status, "not_ready");
});
test("request IDs are server generated, unique, and returned on errors", async () => {
  const first = await request(app).get("/api/missing").set("X-Request-Id", "untrusted").expect(404);
  const second = await request(app).get("/api/missing").expect(404);
  assert.match(first.headers["x-request-id"], /^[a-f0-9-]{36}$/);
  assert.equal(first.body.error.requestId, first.headers["x-request-id"]);
  assert.notEqual(first.headers["x-request-id"], second.headers["x-request-id"]);
});
test("security and no-cache headers are present", async () => {
  const response = await request(app).get("/api/foundation").expect(200);
  assert.equal(response.headers["cache-control"], "no-store");
  assert.equal(response.headers["x-content-type-options"], "nosniff");
  assert.ok(response.headers["content-security-policy"]);
  assert.equal(response.headers["x-powered-by"], undefined);
});
test("unlisted origins are denied and not reflected", async () => {
  const response = await request(app).get("/api/foundation").set("Origin", "https://untrusted.invalid").expect(403);
  assert.equal(response.body.error.code, "ORIGIN_FORBIDDEN");
  assert.equal(response.headers["access-control-allow-origin"], undefined);
});
test("same-host browser requests are allowed in development when no explicit origins are configured", async () => {
  const response = await request(app).post("/api/auth/panel-access")
    .set("Host", "airdrop-launchpad-preview.invalid")
    .set("Origin", "http://airdrop-launchpad-preview.invalid")
    .send({ panel: "user" })
    .expect(401);
  assert.equal(response.body.error.code, "AUTHENTICATION_REQUIRED");
  assert.equal(response.headers["access-control-allow-origin"], "http://airdrop-launchpad-preview.invalid");
  assert.equal(response.headers["access-control-allow-credentials"], "true");
});
test("public footer returns only configured links and keeps support actions available", async () => {
  const response = await request(app).get("/api/site/footer-settings").expect(200);
  assert.ok(Array.isArray(response.body.socialLinks));
  assert.ok(response.body.telegramSupportUrl === null || isValidTelegramSupportUrl(response.body.telegramSupportUrl));
  assert.ok(response.body.telegramChannelUrl === null || isValidTelegramSupportUrl(response.body.telegramChannelUrl));
  assert.ok(response.body.telegramGroupUrl === null || isValidTelegramSupportUrl(response.body.telegramGroupUrl));
  assert.ok(response.body.supportEmail === null || isValidFooterEmail(response.body.supportEmail));
  for (const link of response.body.socialLinks) {
    assert.equal(isValidFooterSocialUrl(link.platform, link.url), true);
  }
  assert.equal(typeof response.body.footerText, "string");
});
test("public community activity returns real records with validated popup controls", async () => {
  const response = await request(app).get("/api/community/activities").expect(200);
  assert.equal(typeof response.body.publicEnabled, "boolean");
  assert.ok([1, 2, 3].includes(response.body.notificationsPerMinute));
  assert.ok([5, 6, 7].includes(response.body.popupDurationSeconds));
  assert.ok(Array.isArray(response.body.enabledEventTypes));
  assert.ok(response.body.enabledEventTypes.includes("user_joined"));
  assert.ok(Array.isArray(response.body.items));
  assert.ok(response.body.items.length <= 20);
  assert.ok(Array.isArray(response.body.popupEvents));
  assert.ok(response.body.popupEvents.length <= 3);
  for (const item of [...response.body.items, ...response.body.popupEvents]) {
    assert.equal("actorUserId" in item, false);
    assert.equal("email" in item, false);
    assert.equal(item.countryCode === null || /^[A-Z]{2}$/.test(item.countryCode), true);
  }
});
test("community activity settings require an Admin session", async () => {
  const response = await request(app).get("/api/admin/community-activity/settings").expect(401);
  assert.equal(response.body.error.code, "AUTHENTICATION_REQUIRED");
});
test("same-host CORS fallback is never enabled outside development", async () => {
  const production = createApp({
    config: { ...config, environment: "production", allowedOrigins: [] },
    probe: async () => evaluateReadiness("production", {
      connected: true,
      schemaVersion: FOUNDATION_SCHEMA_VERSION,
      databaseEnvironment: "production",
    }),
    openApiDocument: document,
    requestLogger: silent,
  });
  const response = await request(production).post("/api/auth/panel-access")
    .set("Host", "airdrop-launchpad-preview.invalid")
    .set("Origin", "http://airdrop-launchpad-preview.invalid")
    .send({ panel: "user" })
    .expect(403);
  assert.equal(response.body.error.code, "ORIGIN_FORBIDDEN");
});
test("explicitly approved origins receive the correct CORS header", async () => {
  const allowed = createApp({
    config: { ...config, allowedOrigins: ["https://allowed.invalid"] },
    probe: async () => evaluateReadiness("development", healthy), openApiDocument: document, requestLogger: silent,
  });
  const response = await request(allowed).get("/api/foundation").set("Origin", "https://allowed.invalid").expect(200);
  assert.equal(response.headers["access-control-allow-origin"], "https://allowed.invalid");
});
test("approved browser origins can update the user's email preference and admin sender settings", async () => {
  const allowed = createApp({
    config: { ...config, allowedOrigins: ["https://allowed.invalid"] },
    probe: async () => evaluateReadiness("development", healthy), openApiDocument: document, requestLogger: silent,
  });
  const response = await request(allowed).options("/api/account/profile")
    .set("Origin", "https://allowed.invalid")
    .set("Access-Control-Request-Method", "PATCH")
    .expect(204);
  assert.match(response.headers["access-control-allow-methods"], /PATCH/);
  assert.match(response.headers["access-control-allow-methods"], /PUT/);
});
test("malformed JSON receives a safe 400", async () => {
  const response = await request(app).post("/api/unknown").set("Content-Type", "application/json").send("{broken").expect(400);
  assert.equal(response.body.error.code, "INVALID_JSON");
  assert.equal(response.body.stack, undefined);
});
test("oversized bodies receive a safe 413", async () => {
  const response = await request(app).post("/api/unknown").send({ value: "x".repeat(40_000) }).expect(413);
  assert.equal(response.body.error.code, "PAYLOAD_TOO_LARGE");
});
test("unexpected dependency errors do not expose internals", async () => {
  const failing = createApp({
    config, probe: async () => { throw new Error("internal-private-fixture"); },
    openApiDocument: document, requestLogger: silent,
  });
  const response = await request(failing).get("/api/foundation").expect(500);
  assert.equal(response.body.error.code, "INTERNAL_ERROR");
  assert.ok(!JSON.stringify(response.body).includes("internal-private-fixture"));
});
test("API documentation, stylesheet and machine-readable contract are served", async () => {
  assert.match((await request(app).get("/api/docs").expect(200)).text, /Foundation API/);
  assert.match((await request(app).get("/api/docs.css").expect(200)).headers["content-type"], /css/);
  assert.deepEqual((await request(app).get("/api/openapi.json").expect(200)).body, document);
});
test("documentation escapes contract descriptions", () => {
  const html = renderApiDocumentation({ ...document, info: { ...document.info, description: "<script>bad()</script>" } });
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(!html.includes("<script>"));
});
test("only implemented authentication routes are exposed", async () => {
  for (const path of [
    "/api/admin", "/api/super-admin", "/api/claims", "/api/campaigns",
    "/api/community-voting/campaigns", "/api/admin/community-voting/campaigns",
    "/api/project-desk/projects/retired-project/community-voting",
  ]) {
    await request(app).post(path).send({}).expect(404);
  }
  await request(app).get("/api/community-voting/campaigns").expect(404);
  await request(app).get("/api/admin/community-voting/campaigns").expect(404);
  await request(app).post("/api/auth/register").send({}).expect(400);
});
test("request logs omit query parameters, cookies and authorization headers", async () => {
  const chunks: string[] = [];
  const stream = new Writable({ write(chunk, _encoding, callback) { chunks.push(String(chunk)); callback(); } });
  const loggingApp = createApp({
    config, probe: async () => evaluateReadiness("development", healthy), openApiDocument: document,
    requestLogger: pino({}, stream),
  });
  await request(loggingApp).get("/api/health/live?token=query-private-fixture")
    .set("Authorization", "Bearer header-private-fixture").set("Cookie", "session=cookie-private-fixture").expect(200);
  const logs = chunks.join("");
  assert.ok(logs.includes("/api/health/live"));
  for (const value of ["query-private-fixture", "header-private-fixture", "cookie-private-fixture"]) {
    assert.ok(!logs.includes(value));
  }
});
test("not-found and terminal error middleware never expose stack traces", async () => {
  const isolated = express();
  isolated.use((_req, _res, next) => next(new Error("hidden-fixture")));
  // Test the reusable handler with the same required request context as pino-http.
  isolated.use((error: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    req.id = "fixture";
    req.log = silent;
    errorHandler(error, req, res, next);
  });
  isolated.use(notFound);
  const response = await request(isolated).get("/").expect(500);
  assert.equal(response.body.error.requestId, "fixture");
  assert.ok(!response.text.includes("hidden-fixture"));
});
