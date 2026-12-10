import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import request from "supertest";
import pino from "pino";
import pinoHttp from "pino-http";
import type { ExpressRequestWithAuth } from "@clerk/express";
import { appUsers, createDatabase, pool, projects, projectCampaigns } from "@workspace/db";
import { eq } from "drizzle-orm";
import { createAirdropCalendarRouter } from "../src/routes/airdrop-calendar";
import { errorHandler } from "../src/middlewares/errors";
import { calendarDateRange, calendarStatus, secureCalendarUrl } from "../src/lib/airdrop-calendar";

after(async () => { await pool.end(); });

test("calendar uses real UTC days, bounded inclusive ranges and discovery status precedence", () => {
  assert.equal(calendarDateRange("2028-02-29", "2028-03-01").endExclusive.toISOString(), "2028-03-02T00:00:00.000Z");
  for (const [from, to] of [["2027-02-29", "2027-03-01"], ["2028-03-01", "2028-02-29"], ["2026-01-01", "2027-01-02"]]) {
    assert.throws(() => calendarDateRange(from, to));
  }
  const base = { startsAt: "2030-01-01T00:00:00Z", endsAt: "2030-02-01T00:00:00Z", enabled: true, exhausted: false, statusOverride: null };
  assert.equal(calendarStatus(base, Date.parse("2029-01-01")), "upcoming");
  assert.equal(calendarStatus(base, Date.parse("2030-01-01")), "running");
  assert.equal(calendarStatus(base, Date.parse("2030-02-01")), "complete");
  assert.equal(calendarStatus({ ...base, enabled: false }, Date.parse("2030-01-20")), "inactive");
  assert.equal(calendarStatus({ ...base, exhausted: true }, Date.parse("2030-01-20")), "complete");
  assert.equal(calendarStatus({ ...base, statusOverride: "inactive" }, Date.parse("2031-01-01")), "inactive");
  assert.throws(() => secureCalendarUrl("javascript:alert(1)", "Website"));
  assert.throws(() => secureCalendarUrl("https://name:secret@example.org", "Website"));
});

test("calendar APIs synchronize approved shared records, enforce access, filter, paginate and preserve removed campaigns", async () => {
  const namespace = `calendar_${process.pid}_${randomUUID().replaceAll("-", "")}`;
  await pool.query(`CREATE SCHEMA "${namespace}"`);
  const fixture = createDatabase(process.env.DATABASE_URL!, { options: `-c search_path=${namespace}` });
  try {
    for (const table of ["app_users", "projects", "project_campaigns", "campaign_funding_monitor", "platform_settings", "admin_activity"]) {
      await fixture.pool.query(`CREATE TABLE "${table}" (LIKE public."${table}" INCLUDING ALL)`);
    }
    const database = fixture.db;
    await database.insert(appUsers).values([
      { clerkUserId: "calendar-admin", role: "admin" },
      { clerkUserId: "calendar-owner", role: "project_owner" },
      { clerkUserId: "calendar-user", role: "user" },
    ]);
    const [project] = await database.insert(projects).values({
      ownerUserId: "calendar-owner", name: "Calendar Project", description: "Existing campaign for isolated calendar tests.",
      tokenName: "Test Token", tokenSymbol: "TEST", tokenDetails: "Testing only",
      tokenContractAddress: "", network: "Ethereum", smartContractDetails: "Not attached",
      website: "https://example.org", isEnabled: false, isPubliclyVisible: false, status: "approved",
      publishedSnapshot: {
        name: "Calendar Project", companyName: "Calendar Company", description: "Approved public project description.",
        website: "https://example.org", category: null, logoPath: null, bannerPath: null, projectImages: [],
        tokenName: "Test Token", tokenSymbol: "TEST", tokenDetails: "Testing only",
        tokenContractAddress: "", network: "Ethereum", smartContractDetails: "Not attached",
        documentationUrl: null, socialLinks: [], additionalInformation: null,
      },
    }).returning();
    const from = "2040-01-01", to = "2040-01-31";
    const base = {
      projectId: project!.id, ownerUserId: "calendar-owner", name: "Private draft campaign",
      description: "Unapproved details must stay private.", startsAt: new Date("2040-02-01T00:00:00Z"),
      endsAt: new Date("2040-03-01T00:00:00Z"), network: "Ethereum", airdropType: "mainnet",
      tokenSymbol: "TEST", tokenDistributionDetails: "Test data only", gasPayer: "user",
      status: "review_pending", isEnabled: true,
      publishedSnapshot: {
        name: "Approved Campaign", description: "Approved campaign summary for the public calendar.",
        startsAt: "2040-01-01T00:00:00.000Z", endsAt: "2040-01-31T23:59:00.000Z",
        network: "Ethereum", airdropType: "mainnet",
      },
    };
    const campaigns = await database.insert(projectCampaigns).values(
      Array.from({ length: 26 }, (_, i) => ({ ...base, displayOrder: i })),
    ).returning();
    const id = campaigns[0]!.id;
    // Never expose a never-approved draft.
    await database.insert(projectCampaigns).values({ ...base, publishedSnapshot: null });
    const app = express();
    app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
    app.use(express.json());
    app.use(((req, _res, next) => {
      (req as ExpressRequestWithAuth).auth = Object.assign(
        () => ({ userId: req.get("x-test-user-id") || null, tokenType: "session_token" }),
        { [Symbol.for("@clerk/express.auth")]: true },
      ) as ExpressRequestWithAuth["auth"];
      next();
    }) satisfies RequestHandler);
    app.use("/api", createAirdropCalendarRouter(database));
    app.use(errorHandler);
    const admin = { "x-test-user-id": "calendar-admin" };
    const publicList = "/api/calendar/projects";
    const eventsPath = "/api/calendar/events";
    const adminPath = "/api/admin/calendar/campaigns";
    await request(app).get(adminPath).expect(401);
    for (const who of ["calendar-user", "calendar-owner"]) {
      await request(app).get(adminPath).set("x-test-user-id", who).expect(403);
      await request(app).put(`${adminPath}/${id}`).set("x-test-user-id", who).send({}).expect(403);
      await request(app).delete(`${adminPath}/${id}`).set("x-test-user-id", who).expect(403);
    }
    const list = await request(app).get(publicList).query({ from, to, status: "upcoming" }).expect(200);
    assert.equal(list.body.items.length, 20);
    assert.equal(list.body.total, 26);
    assert.equal(list.body.items[0].projectName, "Calendar Project");
    assert.equal(list.body.items[0].campaignName, "Approved Campaign");
    assert.equal(list.body.items[0].startsAt, "2040-01-01T00:00:00.000Z");
    const secondPage = await request(app).get(publicList).query({ from, to, offset: 20 }).expect(200);
    assert.equal(secondPage.body.items.length, 6);
    assert.ok(!list.body.items.some((a: {campaignId: string}) => secondPage.body.items.some((b: {campaignId: string}) => a.campaignId === b.campaignId)));
    const events = await request(app).get(eventsPath).query({ from, to }).expect(200);
    assert.equal(events.body.items.length, 52);
    assert.equal(events.body.items.filter((e: {date: string}) => e.date === from).length, 26);
    assert.equal(events.body.items.filter((e: {date: string}) => e.date === to).length, 26);
    assert.equal(events.body.timezone, "UTC");
    assert.equal((await request(app).get(eventsPath).query({ from, to, dateField: "ending" }).expect(200)).body.items.length, 26);
    assert.equal((await request(app).get(publicList).query({ from: "2040-01-12", to: "2040-01-12" }).expect(200)).body.total, 26);
    assert.equal((await request(app).get(publicList).query({ from, to, network: "Solana" }).expect(200)).body.total, 0);
    assert.equal((await request(app).get(publicList).query({ from, to, airdropType: "testnet" }).expect(200)).body.total, 0);
    assert.equal((await request(app).get(publicList).query({ from, to, q: "Calendar Company" }).expect(200)).body.total, 26);
    assert.equal((await request(app).get(publicList).query({ from, to, q: "%_" }).expect(200)).body.total, 0);
    for (const bad of [{ from: "2027-02-29", to }, { from, to: "2042-01-01" }, { from, to, limit: 1000 }]) {
      await request(app).get(publicList).query(bad).expect(400);
    }
    const data = {
      projectName: "Updated Calendar Project", campaignName: "Updated Approved Campaign",
      website: "https://example.org/updated", shortDescription: "Short public information.",
      startsAt: "2040-01-02T00:30:00.000Z", endsAt: "2040-02-01T00:30:00.000Z",
      network: "Ethereum", airdropType: "testnet", statusOverride: null,
      claimStatus: "live", claimUrl: "https://example.org/claim", calendarEnabled: true,
    };
    await request(app).put(`${adminPath}/${id}`).set(admin).send({ ...data, endsAt: data.startsAt }).expect(400);
    await request(app).put(`${adminPath}/${id}`).set(admin).send({ ...data, claimUrl: null }).expect(400);
    await request(app).put(`${adminPath}/${id}`).set(admin).send({ ...data, claimUrl: "https://name:secret@example.org" }).expect(400);
    await request(app).put(`${adminPath}/${id}`).set(admin).send({ ...data, network: "Not a Network" }).expect(400);
    const saved = await request(app).put(`${adminPath}/${id}`).set(admin).send(data).expect(200);
    assert.equal(saved.body.projectName, data.projectName);
    assert.equal(saved.body.startsAt, data.startsAt);
    assert.equal(saved.body.claimStatus, "live");
    const changed = await request(app).get(publicList).query({ from, to, claimStatus: "live", airdropType: "testnet" }).expect(200);
    assert.equal(changed.body.total, 1);
    assert.equal(changed.body.items[0].claimUrl, data.claimUrl);
    assert.equal(changed.body.items[0].shortDescription, data.shortDescription);
    const [dbCampaign] = await database.select().from(projectCampaigns).where(eq(projectCampaigns.id, id));
    assert.equal(dbCampaign!.description, base.description);
    assert.equal(dbCampaign!.publishedSnapshot!.description, base.publishedSnapshot.description);
    assert.equal(dbCampaign!.status, "review_pending");
    const [dbProject] = await database.select().from(projects).where(eq(projects.id, project!.id));
    assert.equal(dbProject!.publishedSnapshot!.website, data.website);
    assert.equal(dbProject!.name, data.projectName);
    await request(app).put(`${adminPath}/${id}`).set(admin).send({ ...data, statusOverride: "inactive" }).expect(200);
    assert.equal((await request(app).get(publicList).query({ from, to, status: "inactive" }).expect(200)).body.total, 1);
    await request(app).put(`${adminPath}/${id}`).set(admin).send({ ...data, statusOverride: "complete", claimStatus: "closed" }).expect(200);
    assert.equal((await request(app).get(publicList).query({ from, to, status: "complete", claimStatus: "closed" }).expect(200)).body.total, 1);
    await request(app).delete(`${adminPath}/${id}`).set(admin).expect(204);
    assert.equal((await request(app).get(publicList).query({ from, to }).expect(200)).body.total, 25);
    const adminList = await request(app).get(adminPath).set(admin).expect(200);
    assert.equal(adminList.body.total, 26);
    assert.equal(adminList.body.items.find((r: { campaignId: string }) => r.campaignId === id).calendarEnabled, false);
    assert.equal((await database.select().from(projectCampaigns).where(eq(projectCampaigns.id, id))).length, 1);
    await request(app).put(`${adminPath}/${id}`).set(admin).send(data).expect(200);
    assert.equal((await request(app).get(publicList).query({ from, to }).expect(200)).body.total, 26);
    // Legacy project visibility flags do not gate approved project records.
    await database.update(projects).set({ isPubliclyVisible: false }).where(eq(projects.id, project!.id));
    assert.equal((await request(app).get(eventsPath).query({ from, to }).expect(200)).body.items.length, 51);
    assert.equal((await request(app).get(publicList).query({ from, to }).expect(200)).body.total, 26);
    // Pending projects stay hidden even when they retain an older snapshot.
    await database.update(projects).set({ status: "review_pending" }).where(eq(projects.id, project!.id));
    assert.equal((await request(app).get(eventsPath).query({ from, to }).expect(200)).body.items.length, 0);
    assert.equal((await request(app).get(publicList).query({ from, to }).expect(200)).body.total, 0);
    assert.ok((await fixture.pool.query("SELECT * FROM admin_activity")).rowCount! >= 5);
  } finally {
    await fixture.pool.end();
    await pool.query(`DROP SCHEMA "${namespace}" CASCADE`);
  }
});
