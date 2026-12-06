import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import pino from "pino";
import request from "supertest";
import { db, signupEmailOtpChallenges, signupEmailOtpRateEvents } from "@workspace/db";
import { eq } from "drizzle-orm";
import { createApp } from "../src/app";
import { readConfig } from "../src/lib/config";
import { evaluateReadiness } from "../src/lib/readiness";
import { generateEmailOtp, hashEmailOtp, hashRateLimitKey } from "../src/lib/email-address";

// Database fixtures exercise verification only. No mock SMTP server, real email, or runtime bypass is used.
async function fixture(run: (context: {
  app: ReturnType<typeof createApp>; email: string; code: string; accountKeyHash: string;
  insert: (fields?: Partial<typeof signupEmailOtpChallenges.$inferInsert>) => Promise<void>;
  logs: () => string;
}) => Promise<void>) {
  const keys = ["SESSION_SECRET", "SMTP_USER", "SMTP_PASSWORD", "DEV_SIGNUP_OTP_LOG"] as const;
  const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const secret = "otp-security-database-fixture-not-production";
  process.env.SESSION_SECRET = secret;
  process.env.DEV_SIGNUP_OTP_LOG = "true"; // Obsolete flag must not activate any fallback.
  delete process.env.SMTP_PASSWORD;
  delete process.env.SMTP_USER;
  const email = `otp-security-${randomUUID()}@example.test`;
  const code = generateEmailOtp();
  const accountKeyHash = hashRateLimitKey(secret, email);
  let logs = "";
  const stream = new Writable({ write(chunk, _encoding, callback) { logs += chunk.toString(); callback(); } });
  const app = createApp({
    config: readConfig({ ...process.env, APP_ENV: "development", NODE_ENV: "test", PORT: "8080" }),
    probe: async () => evaluateReadiness("development", { connected: true, schemaVersion: 13, databaseEnvironment: "development" }),
    openApiDocument: { info: { title: "API", version: "0.1.0" }, paths: {} },
    requestLogger: pino({ level: "info" }, stream),
  });
  try {
    await run({
      app, email, code, accountKeyHash, logs: () => logs,
      async insert(fields = {}) {
        await db.insert(signupEmailOtpChallenges).values({
          email, normalizedEmail: email, codeHash: hashEmailOtp(secret, email, code),
          requesterIpHash: hashRateLimitKey(secret, "fixture"),
          expiresAt: new Date(Date.now() + 600_000), ...fields,
        });
      },
    });
    assert.ok(!logs.includes(code), "request logs must not contain a verification code");
  } finally {
    await db.delete(signupEmailOtpChallenges).where(eq(signupEmailOtpChallenges.normalizedEmail, email));
    await db.delete(signupEmailOtpRateEvents).where(eq(signupEmailOtpRateEvents.accountKeyHash, accountKeyHash));
    for (const key of keys) {
      if (original[key] === undefined) delete process.env[key]; else process.env[key] = original[key];
    }
  }
}

test("missing SMTP fails closed even with the old development flag enabled", () => fixture(async ({ app, email }) => {
  const response = await request(app).post("/api/auth/signup-email-otp").send({ email }).expect(503);
  assert.equal(response.body.error.code, "EMAIL_VERIFICATION_UNAVAILABLE");
  assert.equal(response.headers["cache-control"], "no-store");
  assert.equal("developmentOtp" in response.body, false);
  assert.equal("code" in response.body, false);
}));

test("a valid code verifies once and replay cannot extend the handoff period", () => fixture(async ({ app, email, code, insert }) => {
  await insert();
  const verified = await request(app).post("/api/auth/signup-email-otp/verify").send({ email, code }).expect(200);
  assert.deepEqual(verified.body, { email, verified: true });
  const [before] = await db.select().from(signupEmailOtpChallenges).where(eq(signupEmailOtpChallenges.normalizedEmail, email));
  await request(app).post("/api/auth/signup-email-otp/verify").send({ email, code }).expect(400);
  const [after] = await db.select().from(signupEmailOtpChallenges).where(eq(signupEmailOtpChallenges.normalizedEmail, email));
  assert.equal(after?.expiresAt.toISOString(), before?.expiresAt.toISOString());
}));

test("expired and consumed codes cannot verify", () => fixture(async ({ app, email, code, insert }) => {
  await insert({ expiresAt: new Date(Date.now() - 1000) });
  await request(app).post("/api/auth/signup-email-otp/verify").send({ email, code }).expect(400);
  await db.update(signupEmailOtpChallenges).set({ expiresAt: new Date(Date.now() + 600_000), consumedAt: new Date() })
    .where(eq(signupEmailOtpChallenges.normalizedEmail, email));
  await request(app).post("/api/auth/signup-email-otp/verify").send({ email, code }).expect(400);
}));

test("ten incorrect attempts lock out even the correct code", () => fixture(async ({ app, email, code, insert }) => {
  await insert();
  const wrong = code === "000000" ? "000001" : "000000";
  for (let attempt = 1; attempt <= 10; attempt += 1) {
    await request(app).post("/api/auth/signup-email-otp/verify").send({ email, code: wrong }).expect(attempt === 10 ? 429 : 400);
  }
  await request(app).post("/api/auth/signup-email-otp/verify").send({ email, code }).expect(429);
}));

test("the tenth code-entry attempt can still succeed after nine mistakes", () => fixture(async ({ app, email, code, insert }) => {
  await insert();
  const wrong = code === "000000" ? "000001" : "000000";
  for (let attempt = 1; attempt <= 9; attempt += 1) {
    await request(app).post("/api/auth/signup-email-otp/verify").send({ email, code: wrong }).expect(400);
  }
  await request(app).post("/api/auth/signup-email-otp/verify").send({ email, code }).expect(200);
}));

test("missing challenges cannot bypass the ten-failure mailbox limit", () => fixture(async ({ app, email, accountKeyHash }) => {
  await db.insert(signupEmailOtpRateEvents).values(Array.from({ length: 10 }, () => ({
    accountKeyHash, ipHash: hashRateLimitKey("fixture", randomUUID()), kind: "failed_verify",
  })));
  await request(app).post("/api/auth/signup-email-otp/verify").send({ email, code: "000000" }).expect(429);
}));

test("codes are bound to signup purpose and the exact canonical mailbox", () => fixture(async ({ app, email, code, insert }) => {
  await insert({ codeHash: hashEmailOtp("otp-security-database-fixture-not-production", `wallet-change:${email}`, code) });
  await request(app).post("/api/auth/signup-email-otp/verify").send({ email, code }).expect(400);
}));

test("resend cooldown rejects a second request before SMTP is contacted", () => fixture(async ({ app, email, accountKeyHash }) => {
  process.env.SMTP_USER = "fixture@example.test";
  process.env.SMTP_PASSWORD = "test-only-no-network-will-be-called";
  await db.insert(signupEmailOtpRateEvents).values({
    accountKeyHash, ipHash: hashRateLimitKey("fixture", randomUUID()), kind: "request",
  });
  const response = await request(app).post("/api/auth/signup-email-otp").send({ email }).expect(429);
  assert.equal(response.body.error.code, "EMAIL_VERIFICATION_RATE_LIMITED");
  assert.equal("developmentOtp" in response.body, false);
}));

test("resend caps ten requests per canonical mailbox in fifteen minutes", () => fixture(async ({ app, email, accountKeyHash }) => {
  process.env.SMTP_USER = "fixture@example.test";
  process.env.SMTP_PASSWORD = "test-only-no-network-will-be-called";
  await db.insert(signupEmailOtpRateEvents).values(Array.from({ length: 10 }, () => ({
    accountKeyHash, ipHash: hashRateLimitKey("fixture", randomUUID()), kind: "request",
    createdAt: new Date(Date.now() - 120_000),
  })));
  await request(app).post("/api/auth/signup-email-otp").send({ email }).expect(429);
}));

test("IP limits also apply to verification requests with no live challenge", () => fixture(async ({ app, email, accountKeyHash }) => {
  const ip = "198.51.100.197";
  await db.insert(signupEmailOtpRateEvents).values(Array.from({ length: 100 }, () => ({
    accountKeyHash, ipHash: hashRateLimitKey("otp-security-database-fixture-not-production", ip), kind: "failed_verify",
  })));
  await request(app).post("/api/auth/signup-email-otp/verify").set("X-Forwarded-For", ip).send({ email, code: "000000" }).expect(429);
}));

test("simultaneous verification requests cannot redeem the same code twice", () => fixture(async ({ app, email, code, insert }) => {
  await insert();
  const responses = await Promise.all([1, 2].map(() =>
    request(app).post("/api/auth/signup-email-otp/verify").send({ email, code })));
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 400]);
}));
