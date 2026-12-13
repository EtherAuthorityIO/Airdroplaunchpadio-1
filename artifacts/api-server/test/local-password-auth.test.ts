import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, describe, it } from "node:test";
import request from "supertest";
import { eq } from "drizzle-orm";
import { appSessions, appUsers, db, passwordResetOtpChallenges, signupEmailOtpChallenges } from "@workspace/db";
import { createApp } from "../src/app";
import { hashPassword, SESSION_COOKIE_NAME, validatePassword, verifyPassword } from "../src/lib/session-auth";
import { hashEmailOtp, normalizeEmailAddress } from "../src/lib/email-address";

const app = createApp({
  config: {
    environment: "development",
    port: 0,
    allowedOrigins: [],
    shutdownTimeoutMs: 1000,
  },
  probe: {
    check: async () => ({ ok: true, database: "ok" as const, installation: "ok" as const }),
  },
  openApiDocument: {
    openapi: "3.1.0",
    info: { title: "Test", version: "0.0.0" },
    paths: {},
  },
});

const createdEmails: string[] = [];

after(async () => {
  for (const email of createdEmails) {
    const normalized = normalizeEmailAddress(email);
    const [user] = await db.select({ id: appUsers.clerkUserId }).from(appUsers).where(eq(appUsers.normalizedEmail, normalized));
    if (user) {
      await db.delete(appSessions).where(eq(appSessions.userId, user.id));
      await db.delete(appUsers).where(eq(appUsers.clerkUserId, user.id));
    }
    await db.delete(signupEmailOtpChallenges).where(eq(signupEmailOtpChallenges.normalizedEmail, normalized));
    await db.delete(passwordResetOtpChallenges).where(eq(passwordResetOtpChallenges.normalizedEmail, normalized));
  }
});

describe("App-owned PostgreSQL authentication (6-character password minimum)", () => {
  it("validates 6-character minimum and hashes/verifies passwords with scrypt", async () => {
    assert.ok(validatePassword("12345") !== null);
    assert.equal(validatePassword("123456"), null);
    assert.equal(validatePassword("abc123"), null);

    const hash = await hashPassword("abc123");
    assert.ok(hash.startsWith("scrypt$"));
    assert.equal(await verifyPassword("abc123", hash), true);
    assert.equal(await verifyPassword("wrong1", hash), false);
  });

  it("registers with a 6-character password after signup OTP, maintains session, logs in, and logs out", async () => {
    const email = `local-auth-${randomUUID().slice(0, 8)}@example.com`;
    createdEmails.push(email);
    const normalizedEmail = normalizeEmailAddress(email);

    // Rejects passwords shorter than 6 characters
    const shortRes = await request(app)
      .post("/api/auth/register")
      .send({ email, password: "12345", countryCode: "IN" });
    assert.equal(shortRes.status, 400);

    // Rejects registration without verified signup email OTP
    const noOtpRes = await request(app)
      .post("/api/auth/register")
      .send({ email, password: "abc123", countryCode: "IN" });
    assert.equal(noOtpRes.status, 403);
    assert.equal(noOtpRes.body.error.code, "SIGNUP_EMAIL_OTP_REQUIRED");

    // Seed a verified signup OTP challenge (preserving the untouched OTP gate contract)
    const now = new Date();
    await db.insert(signupEmailOtpChallenges).values({
      email,
      normalizedEmail,
      codeHash: "verified-in-test",
      requesterIpHash: "test-ip",
      failedAttempts: 0,
      expiresAt: new Date(now.getTime() + 10 * 60 * 1000),
      verifiedAt: now,
    });

    // Registers cleanly with a 6-character password
    const registerRes = await request(app)
      .post("/api/auth/register")
      .send({ email, password: "abc123", countryCode: "IN" });
    assert.equal(registerRes.status, 201);
    assert.equal(registerRes.body.user.email, email);
    assert.equal(registerRes.body.user.role, "user");
    const [registeredUser] = await db.select({
      clerkUserId: appUsers.clerkUserId,
      internalUserId: appUsers.internalUserId,
    }).from(appUsers).where(eq(appUsers.normalizedEmail, normalizedEmail));
    assert.ok(registeredUser);
    assert.equal((await request(app)
      .post("/api/auth/register")
      .send({ email, password: "other1", countryCode: "IN" })).status, 409);
    const setCookies = registerRes.headers["set-cookie"];
    assert.ok(Array.isArray(setCookies) && setCookies.some((c: string) => c.startsWith(`${SESSION_COOKIE_NAME}=`)));
    const sessionCookie = setCookies.find((c: string) => c.startsWith(`${SESSION_COOKIE_NAME}=`))!.split(";")[0]!;

    // Session endpoint recognizes the cookie
    const sessionRes = await request(app)
      .get("/api/auth/session")
      .set("Cookie", sessionCookie);
    assert.equal(sessionRes.status, 200);
    assert.equal(sessionRes.body.authenticated, true);
    assert.equal(sessionRes.body.user.email, email);

    // Panel access works with app-owned session cookie
    const panelRes = await request(app)
      .post("/api/auth/panel-access")
      .set("Cookie", sessionCookie)
      .send({ panel: "user" });
    assert.equal(panelRes.status, 200);
    assert.equal(panelRes.body.allowed, true);

    // Logout revokes session
    const logoutRes = await request(app)
      .post("/api/auth/logout")
      .set("Cookie", sessionCookie);
    assert.equal(logoutRes.status, 200);

    const afterLogoutRes = await request(app)
      .get("/api/auth/session")
      .set("Cookie", sessionCookie);
    assert.equal(afterLogoutRes.status, 200);
    assert.equal(afterLogoutRes.body.authenticated, false);

    // Login rejects wrong password and accepts the 6-character password
    const badLogin = await request(app)
      .post("/api/auth/login")
      .send({ email, password: "wrong!" });
    assert.equal(badLogin.status, 401);

    const goodLogin = await request(app)
      .post("/api/auth/login")
      .send({ email, password: "abc123" });
    assert.equal(goodLogin.status, 200);
    assert.equal(goodLogin.body.user.email, email);

    const loginCookie = goodLogin.headers["set-cookie"].find((cookie: string) => cookie.startsWith(`${SESSION_COOKIE_NAME}=`))!.split(";")[0]!;
    const secret = "local-password-auth-reset-test-secret";
    const previousSecret = process.env.SESSION_SECRET;
    process.env.SESSION_SECRET = secret;
    const resetCode = "013579";
    await db.insert(passwordResetOtpChallenges).values({
      email,
      normalizedEmail,
      codeHash: hashEmailOtp(secret, normalizedEmail, resetCode),
      requesterIpHash: "local-auth-test-ip",
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    const shortReset = await request(app)
      .post("/api/auth/password-reset/confirm")
      .send({ email, code: resetCode, newPassword: "12345" });
    assert.equal(shortReset.status, 400);
    const reset = await request(app)
      .post("/api/auth/password-reset/confirm")
      .send({ email, code: resetCode, newPassword: "new123" });
    if (previousSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = previousSecret;
    assert.equal(reset.status, 200);
    assert.equal((await request(app).get("/api/auth/session").set("Cookie", loginCookie)).body.authenticated, false);
    const [afterResetUser] = await db.select({
      clerkUserId: appUsers.clerkUserId,
      internalUserId: appUsers.internalUserId,
    }).from(appUsers).where(eq(appUsers.normalizedEmail, normalizedEmail));
    assert.deepEqual(afterResetUser, registeredUser);
    assert.equal((await request(app).post("/api/auth/login").send({ email, password: "abc123" })).status, 401);
    assert.equal((await request(app).post("/api/auth/login").send({ email, password: "new123" })).status, 200);
  });
});
