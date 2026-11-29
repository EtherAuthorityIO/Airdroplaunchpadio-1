import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
import pino from "pino";
import request from "supertest";
import {
  db,
  signupEmailOtpChallenges,
  signupEmailOtpRateEvents,
} from "@workspace/db";
import { eq } from "drizzle-orm";
import { createApp } from "../src/app";
import { readConfig } from "../src/lib/config";
import { evaluateReadiness } from "../src/lib/readiness";
import { hashRateLimitKey, normalizeEmailAddress } from "../src/lib/email-address";

const openApiDocument = {
  info: { title: "API", version: "0.1.0" },
  paths: {},
};

test("development signup OTP preview matches the real challenge and is not cached", async () => {
  const originalEnv = {
    APP_ENV: process.env.APP_ENV,
    NODE_ENV: process.env.NODE_ENV,
    DEV_SIGNUP_OTP_LOG: process.env.DEV_SIGNUP_OTP_LOG,
    SESSION_SECRET: process.env.SESSION_SECRET,
  };
  const secret = "temporary-otp-flow-test-session-secret";
  const email = `signup-${randomUUID()}@example.test`;
  const normalizedEmail = normalizeEmailAddress(email);
  const ip = `198.51.100.${10 + Math.floor(Math.random() * 200)}`;
  const accountKeyHash = hashRateLimitKey(secret, normalizedEmail);
  let logOutput = "";
  const logSink = new Writable({
    write(chunk, _encoding, callback) {
      logOutput += chunk.toString();
      callback();
    },
  });

  Object.assign(process.env, {
    APP_ENV: "development",
    NODE_ENV: "development",
    DEV_SIGNUP_OTP_LOG: "true",
    SESSION_SECRET: secret,
  });
  const app = createApp({
    config: readConfig({
      ...process.env,
      APP_ENV: "development",
      NODE_ENV: "development",
      PORT: "8080",
      DATABASE_URL: process.env.DATABASE_URL,
    }),
    probe: async () => evaluateReadiness("development", {
      connected: true,
      schemaVersion: 7,
      databaseEnvironment: "development",
    }),
    openApiDocument,
    requestLogger: pino({ level: "warn" }, logSink),
  });

  try {
    const response = await request(app)
      .post("/api/auth/signup-email-otp")
      .set("X-Forwarded-For", ip)
      .send({ email })
      .expect(202);

    assert.equal(
      response.body.message,
      "If this address can be registered, the temporary code will appear in the API Server development log.",
    );
    assert.equal(response.headers["cache-control"], "no-store");

    const logLine = logOutput.split("\n").find((line) =>
      line.includes("Temporary development signup OTP"),
    );
    assert.ok(logLine, "the API logger should capture the temporary code");
    const entry = JSON.parse(logLine) as { otpCode?: string; expiresAt?: string };
    assert.match(entry.otpCode ?? "", /^\d{6}$/);
    assert.equal(response.body.developmentOtp.code, entry.otpCode);
    assert.equal(response.body.developmentOtp.expiresAt, entry.expiresAt);
    assert.ok(Date.parse(entry.expiresAt ?? ""));
    assert.ok(!logOutput.includes(email), "the log must not contain the email address");

    const verified = await request(app)
      .post("/api/auth/signup-email-otp/verify")
      .set("X-Forwarded-For", ip)
      .send({ email, code: entry.otpCode })
      .expect(200);
    assert.equal(verified.body.verified, true);
    assert.equal(verified.body.email, email);
  } finally {
    await db.delete(signupEmailOtpChallenges)
      .where(eq(signupEmailOtpChallenges.normalizedEmail, normalizedEmail));
    await db.delete(signupEmailOtpRateEvents)
      .where(eq(signupEmailOtpRateEvents.accountKeyHash, accountKeyHash));

    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
