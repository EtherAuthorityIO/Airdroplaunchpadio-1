import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import request from "supertest";
import pino from "pino";
import pinoHttp from "pino-http";
import type { ExpressRequestWithAuth } from "@clerk/express";
import {
  createDatabase, pool, appUsers, projects, projectCampaigns, analyticsSettings, analyticsVisitors,
  analyticsVisitorDays, analyticsUserDays, analyticsTrackingPauses, campaignTaskCompletions, campaignClaimAttempts, campaignFundingMonitor,
} from "@workspace/db";
import { createPlatformAnalyticsRouter } from "../src/routes/platform-analytics";
import { analyticsRange } from "../src/lib/platform-analytics";
import { errorHandler } from "../src/middlewares/errors";

after(async () => { await pool.end(); });
test("analytics uses bounded real UTC dates and rejects incomplete or future reporting ranges", () => {
  const now = new Date("2032-03-02T12:00:00Z");
  assert.equal(analyticsRange({ days: 7 }, now).from, "2032-02-25");
  assert.equal(analyticsRange({ days: 1 }, now).from, "2032-03-02");
  for (const input of [{ from: "2032-01-01" }, { from: "2032-03-03", to: "2032-03-04" }, { from: "2031-02-29", to: "2031-03-01" }, { from: "2030-01-01", to: "2032-03-01" }]) {
    assert.throws(() => analyticsRange(input, now));
  }
});

test("real analytics deduplicates browsers, respects privacy, aggregates historical records, and secures Admin controls", async () => {
  const namespace = `analytics_${process.pid}_${randomUUID().replaceAll("-", "")}`;
  await pool.query(`CREATE SCHEMA "${namespace}"`);
  const fixture = createDatabase(process.env.DATABASE_URL!, { options: `-c search_path=${namespace}` });
  const now = new Date("2032-03-02T12:00:00Z");
  const ua = "Mozilla/5.0 AppleWebKit Safari/537.36";
  try {
    for (const table of ["analytics_settings", "analytics_tracking_pauses", "analytics_visitors", "analytics_visitor_days", "analytics_user_days", "app_users", "projects", "project_campaigns", "campaign_task_completions", "campaign_claim_attempts", "campaign_funding_monitor", "admin_activity"]) {
      await fixture.pool.query(`CREATE TABLE "${table}" (LIKE public."${table}" INCLUDING ALL)`);
    }
    const database = fixture.db;
    await database.insert(analyticsSettings).values({ startedAt: new Date("2032-02-01T00:00:00Z") });
    await database.insert(analyticsTrackingPauses).values([
      { startedAt: new Date("2032-02-28T00:00:00Z"), endedAt: new Date("2032-02-29T00:00:00Z") },
      { startedAt: new Date("2032-03-01T12:00:00Z"), endedAt: new Date("2032-03-01T13:00:00Z") },
    ]);
    await database.insert(appUsers).values([
      { clerkUserId: "analytics-admin", role: "admin", emailVerifiedAt: now, createdAt: new Date("2032-02-01T00:00:00Z") },
      { clerkUserId: "analytics-user", role: "user", emailVerifiedAt: now, createdAt: new Date("2032-03-01T03:00:00Z") },
      { clerkUserId: "analytics-unverified", role: "user", createdAt: now },
    ]);
    const oldBrowser = randomUUID(), newEarlierBrowser = randomUUID();
    await database.insert(analyticsVisitors).values([
      { id: oldBrowser, firstSeenAt: new Date("2032-02-01T00:00:00Z") },
      { id: newEarlierBrowser, firstSeenAt: new Date("2032-03-01T00:00:00Z") },
    ]);
    await database.insert(analyticsVisitorDays).values([
      { visitorId: oldBrowser, day: "2032-03-01" }, { visitorId: oldBrowser, day: "2032-03-02" },
      { visitorId: newEarlierBrowser, day: "2032-03-01" },
    ]);
    await database.insert(analyticsUserDays).values({ userId: "analytics-user", day: "2032-03-01" });
    const [project] = await database.insert(projects).values({
      ownerUserId: "analytics-admin", name: "Private draft must not affect analytics", description: "Isolated test",
      tokenName: "Test", tokenSymbol: "TEST", tokenDetails: "Test only", tokenContractAddress: "", network: "Ethereum",
      smartContractDetails: "Not configured", website: "https://example.org", isEnabled: true, isPubliclyVisible: true,
      publishedSnapshot: { name: "Approved", description: "Test", website: "https://example.org", category: null, logoPath: null, bannerPath: null, projectImages: [], tokenName: "Test", tokenSymbol: "TEST", tokenDetails: "Test", tokenContractAddress: "", network: "Ethereum", smartContractDetails: "", documentationUrl: null, socialLinks: [], additionalInformation: null },
    }).returning();
    const base = {
      projectId: project!.id, ownerUserId: "analytics-admin", name: "Test", description: "Test", startsAt: now, endsAt: new Date("2032-04-01"),
      network: "Ethereum", tokenSymbol: "TEST", tokenDistributionDetails: "Testing only", gasPayer: "user", isEnabled: true,
    };
    const snapshot = (startsAt: string, endsAt: string) => ({ ...base, startsAt, endsAt, taskRewardAmount: "1", referralRewardAmount: "0", tasks: [] });
    const [running] = await database.insert(projectCampaigns).values([
      { ...base, projectId: null, isOfficial: true, publishedSnapshot: snapshot("2032-03-01", "2032-03-10") },
      { ...base, publishedSnapshot: snapshot("2032-03-03", "2032-03-10") },
      { ...base, statusOverride: "inactive", publishedSnapshot: snapshot("2032-03-01", "2032-03-10") },
      { ...base, calendarClaimStatus: "live", calendarClaimUrl: "https://example.org/claim", publishedSnapshot: snapshot("2032-02-01", "2032-03-01") },
      { ...base, name: "Never approved" },
    ]).returning();
    const [exhausted] = await database.insert(projectCampaigns).values({ ...base, publishedSnapshot: snapshot("2032-03-01", "2032-03-10") }).returning();
    await database.insert(campaignFundingMonitor).values({ campaignId: exhausted!.id, completedAt: new Date("2032-03-02T00:00:00Z") });
    await database.insert(campaignTaskCompletions).values([
      { campaignId: running!.id, userClerkId: "analytics-user", taskId: randomUUID(), verificationStatus: "verified", completedAt: new Date("2032-03-01T23:59:59Z") },
      { campaignId: running!.id, userClerkId: "analytics-user", taskId: randomUUID(), verificationStatus: "verified", completedAt: new Date("2032-03-02T00:00:00Z") },
    ]);
    await database.insert(campaignClaimAttempts).values(["awaiting_signature", "failed", "verified"].map((status, i) => ({
      campaignId: running!.id, clerkUserId: "analytics-user", networkId: "ethereum", walletAddress: `test-${i}`, walletIdentity: `test-${i}`,
      attemptNumber: 1, taskSnapshot: [], rewardAmount: "1", tokenSymbol: "TEST", gasPayer: "user", status,
      transactionHash: status === "verified" ? `0x${"1".repeat(64)}` : null,
      verifiedAt: status === "verified" ? new Date("2032-03-02T05:00:00Z") : null, createdAt: new Date("2032-03-01T04:00:00Z"),
    })));
    const app = express();
    app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
    app.use(express.json());
    app.use(((req, _res, next) => {
      (req as ExpressRequestWithAuth).auth = Object.assign(() => ({ userId: req.get("x-test-user-id") || null, tokenType: "session_token" }), { [Symbol.for("@clerk/express.auth")]: true }) as ExpressRequestWithAuth["auth"];
      next();
    }) satisfies RequestHandler);
    app.use("/api", createPlatformAnalyticsRouter(database, () => now));
    app.use(errorHandler);
    const agent = request.agent(app);
    const first = await agent.post("/api/analytics/visit").set("User-Agent", ua).set("x-test-user-id", "analytics-user").expect(200);
    assert.equal(first.body.recorded, true);
    assert.match(String(first.headers["set-cookie"]), /HttpOnly/i);
    await agent.post("/api/analytics/visit").set("User-Agent", ua).set("x-test-user-id", "analytics-user").expect(200);
    for (const header of ["DNT", "Sec-GPC"]) {
      const excluded = await request(app).post("/api/analytics/visit").set("User-Agent", ua).set(header, "1").expect(200);
      assert.equal(excluded.body.reason, "privacy_opt_out");
    }
    assert.equal((await request(app).post("/api/analytics/visit").set("User-Agent", "Googlebot").expect(200)).body.reason, "bot");
    await request(app).post("/api/analytics/visit").set("User-Agent", ua).set("Sec-Fetch-Site", "cross-site").expect(403);
    const report = (await request(app).get("/api/analytics/platform?days=7").expect(200)).body;
    assert.equal(report.points.length, 7);
    assert.deepEqual(report.summary, { visitors: 3, newVisitors: 2, returningVisitors: 1, newUsers: 1, activeUsers: 1, taskCompletions: 2, claimActivities: 3, verifiedClaims: 1, userActivity: 8 });
    assert.equal(report.points.at(-1).counts.visitors, 2);
    assert.equal(report.points.at(-1).counts.claimActivities, 0);
    assert.equal(report.points.at(-1).counts.verifiedClaims, 1);
    assert.equal(report.points.find((point: { date: string }) => point.date === "2032-02-28").trafficMeasured, false);
    assert.equal(report.points.find((point: { date: string }) => point.date === "2032-03-01").trafficPartial, true);
    assert.equal(report.trafficCoverage, "partial");
    assert.deepEqual(report.campaigns, { total: 5, upcoming: 1, running: 1, inactive: 1, completed: 2, claimLive: 1 });
    assert.equal(report.totals.registeredUsers, 2);
    assert.equal(JSON.stringify(report).includes("analytics-user"), false);
    await request(app).get("/api/analytics/platform?days=2").expect(400);
    await request(app).get("/api/admin/platform-analytics").expect(401);
    await request(app).get("/api/admin/platform-analytics").set("x-test-user-id", "analytics-user").expect(403);
    await request(app).put("/api/admin/platform-analytics/settings").set("x-test-user-id", "analytics-user").send({ enabled: false }).expect(403);
    const admin = { "x-test-user-id": "analytics-admin" };
    for (const interval of ["week", "month"]) {
      const grouped = (await request(app).get("/api/admin/platform-analytics").set(admin).query({ from: "2032-03-01", to: "2032-03-02", interval }).expect(200)).body;
      assert.equal(grouped.points.length, 1);
      assert.equal(grouped.points[0].counts.visitors, 3);
      assert.equal(grouped.points[0].counts.activeUsers, 1);
    }
    await request(app).get("/api/admin/platform-analytics?from=2032-03-01").set(admin).expect(400);
    await request(app).get("/api/admin/platform-analytics?interval=year").set(admin).expect(400);
    await request(app).put("/api/admin/platform-analytics/settings").set(admin).send({ enabled: "false" }).expect(400);
    await request(app).get("/api/admin/platform-analytics?from=2032-03-03&to=2032-03-04").set(admin).expect(400);
    await request(app).put("/api/admin/platform-analytics/settings").set(admin).send({ enabled: false }).expect(200);
    assert.equal((await request(app).post("/api/analytics/visit").set("User-Agent", ua).expect(200)).body.reason, "disabled");
    const paused = (await request(app).get("/api/analytics/platform?days=7").expect(200)).body;
    assert.equal(paused.trackingEnabled, false);
    assert.equal(paused.totals.visitors, 3);
    await request(app).put("/api/admin/platform-analytics/settings").set(admin).send({ enabled: true }).expect(200);
    const old = (await request(app).get("/api/admin/platform-analytics").set(admin).query({ from: "2030-01-01", to: "2030-01-02" }).expect(200)).body;
    assert.equal(old.summary.visitors, 0);
    assert.equal(old.points.length, 2);
  } finally {
    await fixture.pool.end();
    await pool.query(`DROP SCHEMA "${namespace}" CASCADE`);
  }
});
