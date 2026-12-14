import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import type { ExpressRequestWithAuth } from "@clerk/express";
import pino from "pino";
import pinoHttp from "pino-http";
import request from "supertest";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  adminActivity,
  appUsers,
  campaignReferralRewards,
  campaignTaskCompletions,
  communityActivities,
  db,
  dashboardAnnouncements,
  inAppNotifications,
  officialCampaignSettings,
  platformSettings,
  pool,
  projectCampaigns,
  projectRevisionHistory,
  projectStatusHistory,
  projects,
  userTelegramOnboarding,
  type Project,
  type ProjectCampaign,
} from "@workspace/db";
import {
  AdminUpdateProjectCampaignBody,
  CreateProjectCampaignBody,
  CreateProjectCampaignResponse,
  GetAdminOfficialCampaignResponse,
  GetOfficialCampaignResponse,
  ListMyProjectCampaignsResponse,
  ListMyProjectsResponse,
  SaveAdminOfficialCampaignBody,
} from "@workspace/api-zod";
import { campaignRecord, isCompleteProject, isValidCampaignTimezone, projectAssetPath, projectRecord, projectSnapshot, resolvePublicProjectStatus } from "../src/lib/project-desk";
import {
  isValidProjectImageMetadata,
  isValidProjectPdfMetadata,
  verifyProjectAssetPdf,
} from "../src/lib/project-asset-storage";
import { publicCampaign } from "../src/routes/project-desk/official-campaign";
import officialCampaignRouter from "../src/routes/project-desk/official-campaign";
import adminProjectDeskRouter from "../src/routes/project-desk/admin";
import ownerProjectDeskRouter from "../src/routes/project-desk/owner";
import publicProjectDeskRouter from "../src/routes/project-desk/public";
import discoveryProjectDeskRouter from "../src/routes/project-desk/discovery";
import taskProgressProjectDeskRouter from "../src/routes/project-desk/task-progress";
import { errorHandler } from "../src/middlewares/errors";

after(async () => { await pool.end(); });

test("opening a campaign task records an unverified action without rewards or completion activity", async () => {
  const userId = `task_action_${randomUUID()}`;
  const projectRecordId = randomUUID();
  const campaignId = randomUUID();
  const taskId = randomUUID();
  const now = Date.now();
  const task = {
    id: taskId,
    type: "telegram_channel",
    name: "Join Telegram",
    instructions: "Join the official campaign channel.",
    url: "https://t.me/example",
    rewardAmount: "12",
    required: true,
  };
  const app = express();
  app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
  app.use(express.json());
  app.use(authForTests());
  app.use("/api", taskProgressProjectDeskRouter);
  app.use(errorHandler);

  try {
    await db.insert(appUsers).values({ clerkUserId: userId, role: "user" });
    await db.insert(userTelegramOnboarding).values({
      clerkUserId: userId,
      grandfatheredAt: new Date(),
    });
    await db.insert(projects).values({
      id: projectRecordId,
      ownerUserId: userId,
      name: "Task verification fixture",
      description: "Isolated fixture for verifying that task clicks do not earn rewards.",
      tokenName: "Fixture Token",
      tokenSymbol: "TEST",
      tokenDetails: "Test token",
      tokenContractAddress: "",
      network: "Ethereum",
      smartContractDetails: "No contract configured",
      website: "https://example.test",
      status: "approved",
      isEnabled: false,
      isPubliclyVisible: true,
      publishedSnapshot: null,
    });
    await db.insert(projectCampaigns).values({
      id: campaignId,
      projectId: projectRecordId,
      ownerUserId: userId,
      name: "Task verification campaign",
      description: "An active campaign fixture for testing unverified task actions.",
      startsAt: new Date(now - 60_000),
      endsAt: new Date(now + 3_600_000),
      network: "Ethereum",
      tokenSymbol: "TEST",
      tasks: [task],
      referralRewardAmount: "25",
      referralRewardDetails: "Referral rewards require verified completion.",
      tokenDistributionDetails: "No transfers in tests.",
      gasPayer: "user",
      status: "approved",
      isEnabled: true,
      publishedSnapshot: {
        name: "Task verification campaign",
        network: "Ethereum",
        tokenSymbol: "TEST",
        gasPayer: "user",
        tasks: [task],
        referralRewardAmount: "25",
      },
    });

    const taskUrl = `/api/project-desk/campaigns/${campaignId}/tasks/${taskId}/completion`;
    const firstClick = await request(app).post(taskUrl).set("x-test-user-id", userId).expect(200);
    assert.equal(firstClick.body.verificationStatus, "unverified");
    assert.equal(firstClick.body.newlyRecorded, true);
    const repeatedClick = await request(app).post(taskUrl).set("x-test-user-id", userId).expect(200);
    assert.equal(repeatedClick.body.verificationStatus, "unverified");
    assert.equal(repeatedClick.body.newlyRecorded, false);

    const progress = await request(app)
      .get(`/api/project-desk/campaigns/${campaignId}/task-progress`)
      .set("x-test-user-id", userId)
      .expect(200);
    assert.equal(progress.body.completedCount, 0);
    assert.equal(progress.body.earnedReward, "0");
    assert.equal(progress.body.tasks[0].completedAt, null);
    assert.ok(progress.body.tasks[0].actionOpenedAt);

    const claim = await request(app)
      .get(`/api/project-desk/campaigns/${campaignId}/claim-status`)
      .set("x-test-user-id", userId)
      .expect(200);
    assert.equal(claim.body.completedCount, 0);
    assert.equal(claim.body.eligibleCount, 0);
    assert.equal(claim.body.eligibleReward, "0");
    assert.equal(claim.body.tasks[0].status, "unverified");
    assert.ok(claim.body.tasks[0].actionOpenedAt);

    assert.equal((await db.select().from(campaignReferralRewards).where(eq(campaignReferralRewards.campaignId, campaignId))).length, 0);
    assert.equal((await db.select().from(communityActivities).where(eq(communityActivities.campaignId, campaignId))).length, 0);
  } finally {
    await db.delete(projectCampaigns).where(eq(projectCampaigns.id, campaignId));
    await db.delete(projects).where(eq(projects.id, projectRecordId));
    await db.delete(appUsers).where(eq(appUsers.clerkUserId, userId));
  }
});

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

test("gas estimate endpoint requires Project Desk access and rejects unsupported networks", async () => {
  const ownerId = `gas_estimate_owner_${randomUUID()}`;
  const app = express();
  app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
  app.use(express.json());
  app.use(authForTests());
  app.use("/api", ownerProjectDeskRouter);
  app.use(errorHandler);
  try {
    await db.insert(appUsers).values({
      clerkUserId: ownerId,
      role: "project_owner",
      email: `gas-estimate-${randomUUID()}@example.test`,
      emailVerifiedAt: new Date(),
    });
    await request(app)
      .post("/api/project-desk/campaigns/gas-estimate")
      .send({ network: "Solana", promotionTarget: 10 })
      .expect(401);
    const unsupported = await request(app)
      .post("/api/project-desk/campaigns/gas-estimate")
      .set("x-test-user-id", ownerId)
      .send({ network: "Solana", promotionTarget: 10 })
      .expect(422);
    assert.equal(unsupported.body.error.code, "GAS_ESTIMATE_NETWORK_UNSUPPORTED");
    assert.match(unsupported.body.error.message, /No fee was estimated/);
  } finally {
    await db.delete(appUsers).where(eq(appUsers.clerkUserId, ownerId));
  }
});

test("project review submission is routed through the explicit submit endpoint", async () => {
  const ownerId = `project_submit_route_${randomUUID()}`;
  const projectId = randomUUID();
  const app = express();
  app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
  app.use(express.json());
  app.use(authForTests());
  app.use("/api", ownerProjectDeskRouter);
  app.use(errorHandler);

  try {
    await db.insert(appUsers).values({ clerkUserId: ownerId, role: "project_owner" });
    await db.insert(projects).values({
      id: projectId,
      ownerUserId: ownerId,
      name: "Project submission route fixture",
      description: "A minimal project record for the submission-route regression test.",
      tokenName: "Route Token",
      tokenSymbol: "RTE",
      tokenDetails: "Test token details.",
      network: "Ethereum",
      smartContractDetails: "Test contract details.",
      website: "https://example.test",
      paymentExempt: true,
    });

    const response = await request(app)
      .post(`/api/project-desk/projects/${projectId}/submit`)
      .set("x-test-user-id", ownerId)
      .expect(409);
    assert.equal(response.body.error.code, "PROJECT_INCOMPLETE");
  } finally {
    await db.delete(projects).where(eq(projects.id, projectId));
    await db.delete(appUsers).where(eq(appUsers.clerkUserId, ownerId));
  }
});

test("new project submissions require a confirmed listing payment", async () => {
  const ownerId = `project_payment_gate_${randomUUID()}`;
  const projectId = randomUUID();
  const app = express();
  app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
  app.use(express.json());
  app.use(authForTests());
  app.use("/api", ownerProjectDeskRouter);
  app.use(errorHandler);

  try {
    await db.insert(appUsers).values({ clerkUserId: ownerId, role: "project_owner" });
    await db.insert(projects).values({
      id: projectId,
      ownerUserId: ownerId,
      name: "New paid listing fixture",
      description: "A new listing that must have a confirmed payment before review.",
      tokenName: "Fixture Token",
      tokenSymbol: "FIX",
      tokenDetails: "Fixture token details.",
      network: "Ethereum",
      smartContractDetails: "Fixture contract details.",
      website: "https://example.test",
      paymentExempt: false,
    });
    const response = await request(app)
      .post(`/api/project-desk/projects/${projectId}/submit`)
      .set("x-test-user-id", ownerId)
      .expect(409);
    assert.equal(response.body.error.code, "PROJECT_PAYMENT_REQUIRED");
  } finally {
    await db.delete(projects).where(eq(projects.id, projectId));
    await db.delete(appUsers).where(eq(appUsers.clerkUserId, ownerId));
  }
});

test("owner drafts save structured fields and complete the Admin-to-public approval flow", async () => {
  const ownerId = `listing_flow_owner_${randomUUID()}`;
  const adminId = `listing_flow_admin_${randomUUID()}`;
  const previousFetch = globalThis.fetch;
  const previousPrivateDirectory = process.env.PRIVATE_OBJECT_DIR;
  const app = express();
  app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
  app.use(express.json());
  app.use(authForTests());
  app.use("/api", ownerProjectDeskRouter);
  app.use("/api", adminProjectDeskRouter);
  app.use("/api", publicProjectDeskRouter);
  app.use("/api", discoveryProjectDeskRouter);
  app.use(errorHandler);
  process.env.PRIVATE_OBJECT_DIR = "/private";
  globalThis.fetch = (async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === "http://127.0.0.1:1106/object-storage/signed-object-url") {
      const body = JSON.parse(String(init?.body)) as { object_name: string };
      const objectId = body.object_name.split("/").at(-1) ?? "asset";
      return new Response(JSON.stringify({ signed_url: `https://storage.example.test/${objectId}` }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (!url.startsWith("https://storage.example.test/")) throw new Error("Unexpected storage request.");
    const objectId = url.split("/").at(-1) ?? "";
    const isPdf = objectId === "whitepaper-id";
    if (init?.method === "HEAD") {
      return new Response(null, {
        status: 200,
        headers: {
          "Content-Type": isPdf ? "application/pdf" : "image/png",
          "Content-Length": isPdf ? "8" : "64",
        },
      });
    }
    return new Response(new TextEncoder().encode("%PDF-1.7"), { status: 200 });
  }) as typeof fetch;

  let projectId: string | undefined;
  try {
    await db.insert(appUsers).values([
      { clerkUserId: ownerId, role: "project_owner", email: "listing-flow-owner@example.test", emailVerifiedAt: new Date() },
      { clerkUserId: adminId, role: "admin", email: "listing-flow-admin@example.test" },
    ]);
    const draft = await request(app)
      .post("/api/project-desk/projects")
      .set("x-test-user-id", ownerId)
      .send({
        name: "Draft Project",
        description: "A saved project draft.",
        tokenName: "Draft Token",
        tokenSymbol: "DRAFT",
        tokenDetails: "Details to complete later.",
        network: "",
        smartContractDetails: "",
        website: null,
        socialLinks: [],
      })
      .expect(201);
    projectId = draft.body.id;
    assert.equal(draft.body.status, "draft");

    await db.update(projects).set({ paymentExempt: true }).where(eq(projects.id, projectId));
    const projectInput = {
      name: "Full Project Listing",
      description: "A complete listing with a public overview and private registration detail.",
      companyName: "Example Protocol Ltd.",
      companyRegistrationCountry: "IN",
      companyRegistrationNumber: "PRIVATE-REG-123",
      companyWebsite: "https://company.example.test",
      companyProfile: "An infrastructure team building open tools.",
      category: "Infrastructure",
      projectType: "Protocol",
      projectLaunchInfo: "Testnet is live; mainnet is planned.",
      aboutProject: "A structured public project overview.",
      projectVision: "Make open infrastructure accessible.",
      projectMission: "Provide reliable tools to developers.",
      problemBeingSolved: "Infrastructure tooling is fragmented.",
      projectSolution: "A unified open protocol.",
      mainFeatures: "Open API; transparent campaign status.",
      productUtility: "Developer infrastructure.",
      ecosystemInformation: "Built for the wider blockchain ecosystem.",
      developmentStage: "Testnet",
      targetAudience: "Developers and project teams.",
      logoPath: `/objects/projects/${projectId}/logo-id`,
      bannerPath: `/objects/projects/${projectId}/banner-id`,
      tokenLogoPath: `/objects/projects/${projectId}/token-logo-id`,
      projectImages: [],
      projectDocuments: [{
        id: randomUUID(),
        fileName: "whitepaper.pdf",
        objectPath: `/objects/projects/${projectId}/whitepaper-id`,
        size: 8,
        role: "whitepaper",
      }],
      tokenName: "Example Protocol Token",
      tokenSymbol: "EPT",
      tokenDetails: "A utility token for protocol participation.",
      tokenTotalSupply: "1000000",
      tokenUtility: "Governance and protocol access.",
      tokenDistribution: "Published allocation details.",
      tokenLaunchInfo: "Launch timing has not been announced.",
      tokenDeployed: false,
      tokenContractAddress: null,
      network: "Ethereum",
      smartContractDetails: "No deployed contract yet.",
      website: "https://project.example.test",
      documentationUrl: "https://docs.example.test",
      socialLinks: [
        { label: "Telegram Group", url: "https://t.me/examplegroup" },
        { label: "Telegram Channel", url: "https://t.me/examplechannel" },
        { label: "X/Twitter", url: "https://x.com/example" },
        { label: "Discord", url: "https://discord.gg/example" },
        { label: "YouTube", url: "https://youtube.com/@example" },
        { label: "Official Blog", url: "https://project.example.test/blog" },
        { label: "GitHub", url: "https://github.com/example" },
      ],
      ownerRepresentativeName: "Project Representative",
      ownerContactEmail: "listing-flow-owner@example.test",
      ownerTelegramHandle: "@exampleowner",
      additionalInformation: "Other verified project information.",
    };
    const saved = await request(app)
      .patch(`/api/project-desk/projects/${projectId}`)
      .set("x-test-user-id", ownerId)
      .send(projectInput)
      .expect(200);
    assert.equal(saved.body.status, "draft");
    assert.equal(saved.body.companyRegistrationCountry, "IN");
    assert.equal(saved.body.tokenLogoPath, `/objects/projects/${projectId}/token-logo-id`);
    assert.equal(saved.body.projectDocuments[0].role, "whitepaper");

    const editableDraft = await request(app)
      .get(`/api/project-desk/projects/${projectId}`)
      .set("x-test-user-id", ownerId)
      .expect(200);
    assert.equal(editableDraft.body.companyRegistrationNumber, "PRIVATE-REG-123");
    assert.equal(editableDraft.body.projectVision, "Make open infrastructure accessible.");
    assert.equal(editableDraft.body.socialLinks.length, 7);

    const submission = await request(app)
      .post(`/api/project-desk/projects/${projectId}/submit`)
      .set("x-test-user-id", ownerId)
      .expect(200);
    assert.equal(submission.body.status, "review_pending");
    assert.equal(submission.body.reviewStage, "submitted");

    const adminQueue = await request(app)
      .get("/api/admin/project-desk/projects")
      .set("x-test-user-id", adminId)
      .expect(200);
    const queuedProject = adminQueue.body.items.find((item: { id: string }) => item.id === projectId);
    assert.ok(queuedProject);
    assert.equal(queuedProject.companyRegistrationNumber, "PRIVATE-REG-123");
    assert.equal(queuedProject.projectDocuments[0].fileName, "whitepaper.pdf");

    const verification = await request(app)
      .patch(`/api/admin/project-desk/projects/${projectId}/review-stage`)
      .set("x-test-user-id", adminId)
      .send({ reviewStage: "under_verification" })
      .expect(200);
    assert.equal(verification.body.reviewStage, "under_verification");

    const approved = await request(app)
      .post(`/api/admin/project-desk/projects/${projectId}/review`)
      .set("x-test-user-id", adminId)
      .send({ decision: "approve" })
      .expect(200);
    assert.equal(approved.body.status, "approved");

    const publicDetail = await request(app).get(`/api/projects/${projectId}`).expect(200);
    assert.equal(publicDetail.body.project.name, "Full Project Listing");
    assert.equal(publicDetail.body.project.companyRegistrationCountry, "IN");
    assert.equal(publicDetail.body.project.projectVision, "Make open infrastructure accessible.");
    assert.equal(publicDetail.body.project.companyWebsite, "https://company.example.test");
    assert.equal("companyRegistrationNumber" in publicDetail.body.project, false);
    assert.equal("ownerContactEmail" in publicDetail.body.project, false);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousPrivateDirectory === undefined) delete process.env.PRIVATE_OBJECT_DIR;
    else process.env.PRIVATE_OBJECT_DIR = previousPrivateDirectory;
    if (projectId) {
      await db.delete(projectStatusHistory).where(eq(projectStatusHistory.projectId, projectId));
      await db.delete(projectRevisionHistory).where(eq(projectRevisionHistory.projectId, projectId));
      await db.delete(adminActivity).where(eq(adminActivity.actorUserId, adminId));
      await db.delete(inAppNotifications).where(eq(inAppNotifications.clerkUserId, ownerId));
      await db.delete(dashboardAnnouncements).where(eq(dashboardAnnouncements.createdBy, adminId));
      await db.delete(projects).where(eq(projects.id, projectId));
    }
    await db.delete(appUsers).where(inArray(appUsers.clerkUserId, [ownerId, adminId]));
  }
});

const projectId = "12c3106f-229d-4ad8-ae4f-2b36cb3f4558";
const completeProject = {
  name: "Example Network",
  description: "A verified protocol with a clear participant reward program.",
  logoPath: `/objects/projects/${projectId}/logo`,
  bannerPath: `/objects/projects/${projectId}/banner`,
  tokenName: "Example Token",
  tokenSymbol: "EXT",
  tokenDetails: "Utility token details for the example network.",
  tokenDeployed: true,
  tokenContractAddress: "0x1234",
  network: "Ethereum",
  smartContractDetails: "Verified contract and audit notes.",
  website: "https://example.test",
  ownerRepresentativeName: "Example Representative",
  ownerContactEmail: "contact@example.test",
  ownerTelegramHandle: "@example",
  socialLinks: [
    { label: "Telegram Group", url: "https://t.me/example" },
    { label: "X/Twitter", url: "https://x.com/example" },
    { label: "YouTube", url: "https://youtube.com/@example" },
    { label: "Official Blog", url: "https://example.test/blog" },
  ],
  projectDocuments: [{
    id: randomUUID(),
    fileName: "whitepaper.pdf",
    objectPath: `/objects/projects/${projectId}/whitepaper-id`,
    size: 2048,
    role: "whitepaper",
  }],
} as Project;

test("project listings require owner contacts, four official links and an uploaded Whitepaper PDF", () => {
  assert.equal(isCompleteProject(completeProject), true);
  assert.equal(isCompleteProject({ ...completeProject, bannerPath: null } as Project), false);
  assert.equal(isCompleteProject({ ...completeProject, website: " " } as Project), false);
  assert.equal(isCompleteProject({ ...completeProject, ownerContactEmail: null } as Project), false);
  assert.equal(isCompleteProject({ ...completeProject, socialLinks: [] } as Project), false);
  assert.equal(isCompleteProject({ ...completeProject, projectDocuments: [] } as Project), false);
  assert.equal(isCompleteProject(completeProject, ["whitepaper", "roadmap"]), false);
  assert.equal(isCompleteProject({
    ...completeProject,
    projectDocuments: [...completeProject.projectDocuments, {
      id: randomUUID(),
      fileName: "roadmap.pdf",
      objectPath: `/objects/projects/${projectId}/roadmap-id`,
      size: 2048,
      role: "roadmap",
    }],
  } as Project, ["whitepaper", "roadmap"]), true);
  assert.equal(isCompleteProject({ ...completeProject, tokenDeployed: false, tokenContractAddress: null } as Project), true);
  assert.equal(isCompleteProject({ ...completeProject, tokenContractAddress: null } as Project), false);
});

test("published project snapshots never include the private company registration number", () => {
  const project = {
    ...completeProject,
    companyRegistrationNumber: "private-registration-value",
  } as Project;
  assert.equal("companyRegistrationNumber" in projectSnapshot(project), false);
});

test("project lifecycle honors dates and never overwrites a manual Admin status", () => {
  const project = { ...completeProject, projectStatusOverride: null } as Project;
  const schedule = (startsAt: Date, endsAt: Date, statusOverride: ProjectCampaign["statusOverride"] = null) => ({
    startsAt,
    endsAt,
    publishedSnapshot: null,
    statusOverride,
    isEnabled: true,
  });
  const now = Date.parse("2026-12-10T12:00:00.000Z");
  assert.equal(resolvePublicProjectStatus(project, [schedule(new Date(now + 60_000), new Date(now + 86_400_000))], now), "upcoming");
  assert.equal(resolvePublicProjectStatus(project, [schedule(new Date(now - 60_000), new Date(now + 86_400_000))], now), "running");
  assert.equal(resolvePublicProjectStatus(project, [schedule(new Date(now - 86_400_000), new Date(now - 60_000))], now), "completed");
  assert.equal(resolvePublicProjectStatus(project, [schedule(new Date(now - 60_000), new Date(now + 86_400_000), "inactive")], now), "inactive");
  assert.equal(resolvePublicProjectStatus(project, [{ ...schedule(new Date(now - 60_000), new Date(now + 86_400_000)), isEnabled: false }], now), "inactive");
  assert.equal(resolvePublicProjectStatus(project, [], now), "inactive");
  assert.equal(resolvePublicProjectStatus({ ...project, projectStatusOverride: "completed" } as Project, [schedule(new Date(now + 60_000), new Date(now + 86_400_000))], now), "completed");
});

test("campaign timezones accept IANA identifiers and reject invalid values", () => {
  assert.equal(isValidCampaignTimezone("UTC"), true);
  assert.equal(isValidCampaignTimezone("Asia/Kolkata"), true);
  assert.equal(isValidCampaignTimezone(null), true);
  assert.equal(isValidCampaignTimezone("Not/A-Timezone"), false);
});

test("project image paths stay scoped to their own project", () => {
  assert.equal(projectAssetPath(projectId, `/objects/projects/${projectId}/asset-id`), true);
  assert.equal(projectAssetPath(projectId, null), true);
  assert.equal(projectAssetPath(projectId, "/objects/projects/another-project/asset-id"), false);
  assert.equal(projectAssetPath(projectId, `/objects/projects/${projectId}-extra/asset-id`), false);
});

test("project records expose category status without legacy publication controls", () => {
  const row = {
    ...completeProject,
    companyName: "Example Company",
    category: "Infrastructure",
    projectImages: [],
    projectDocuments: [{
      id: randomUUID(),
      fileName: "meridian-whitepaper.pdf",
      objectPath: `/objects/projects/${projectId}/whitepaper-id`,
      size: 2048,
    }],
    documentationUrl: null,
    socialLinks: [],
    additionalInformation: null,
    id: projectId,
    status: "approved",
    reviewStage: "submitted",
    isLocked: false,
    paymentExempt: false,
    projectStatusOverride: null,
    inactiveReason: null,
    displayOrder: 1,
    deletedAt: null,
    reviewReason: null,
    version: 1,
    approvedVersion: 1,
    submittedAt: null,
    reviewedAt: null,
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
  } as Project;
  const response = ListMyProjectsResponse.safeParse({ items: [projectRecord(row)] });
  assert.equal(response.success, true);
  if (response.success) {
    assert.equal(response.data.items[0].projectDocuments?.[0]?.fileName, "meridian-whitepaper.pdf");
    assert.equal(response.data.items[0].projectStatus, "inactive");
    assert.equal(response.data.items[0].isArchived, false);
    assert.equal("isPubliclyVisible" in response.data.items[0], false);
  }
});

test("requested corrections and rejected revisions preserve the last published project", async () => {
  const adminId = `correction_admin_${randomUUID()}`;
  const ownerId = `correction_owner_${randomUUID()}`;
  const id = randomUUID();
  const oldSnapshot = {
    name: "Published project version",
    description: "The last approved project description remains visible while corrections are made.",
    companyName: null,
    category: null,
    logoPath: null,
    bannerPath: null,
    projectImages: [],
    projectDocuments: [{
      id: randomUUID(),
      fileName: "approved-audit.pdf",
      objectPath: `/objects/projects/${id}/approved-audit`,
      size: 4096,
    }],
    tokenName: "Published Token",
    tokenSymbol: "PUB",
    tokenDetails: "Published token details.",
    tokenDeployed: false,
    tokenContractAddress: null,
    network: "Ethereum",
    smartContractDetails: "Pre-launch contract details.",
    website: "https://published.example.test",
    documentationUrl: null,
    socialLinks: [],
    additionalInformation: null,
  };
  const app = express();
  app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
  app.use(express.json());
  app.use(authForTests());
  app.use("/api", ownerProjectDeskRouter);
  app.use("/api", adminProjectDeskRouter);
  app.use("/api", publicProjectDeskRouter);
  app.use("/api", discoveryProjectDeskRouter);
  app.use(errorHandler);
  try {
    await db.insert(appUsers).values([
      { clerkUserId: adminId, role: "admin" },
      { clerkUserId: ownerId, role: "project_owner", emailVerifiedAt: new Date() },
    ]);
    await db.insert(projects).values({
      id,
      ownerUserId: ownerId,
      ...oldSnapshot,
      companyRegistrationNumber: "private-registration-value",
      name: "Submitted revision",
      description: "A changed project description awaiting its review decision.",
      website: "https://revision.example.test",
      status: "review_pending",
      isEnabled: true,
      isPubliclyVisible: true,
      version: 2,
      approvedVersion: 1,
      publishedSnapshot: oldSnapshot,
    });

    const correction = await request(app)
      .post(`/api/admin/project-desk/projects/${id}/review`)
      .set("x-test-user-id", adminId)
      .send({ decision: "request_changes", reason: "Add a link to the token audit." })
      .expect(200);
    assert.equal(correction.body.status, "changes_requested");
    assert.equal(correction.body.reviewReason, "Add a link to the token audit.");
    const publicDetailsAfterCorrections = await request(app).get(`/api/projects/${id}`).expect(200);
    assert.equal(publicDetailsAfterCorrections.body.project.name, "Published project version");
    assert.equal("companyRegistrationNumber" in publicDetailsAfterCorrections.body.project, false);

    const rejected = await request(app)
      .post(`/api/admin/project-desk/projects/${id}/review`)
      .set("x-test-user-id", adminId)
      .send({ decision: "reject", reason: "The revised listing is still incomplete." })
      .expect(200);
    assert.equal(rejected.body.status, "rejected");
    assert.equal(rejected.body.reviewReason, "The revised listing is still incomplete.");
    assert.equal("isEnabled" in rejected.body, false);
    assert.equal("isPubliclyVisible" in rejected.body, false);

    const publicDetailsAfterRejection = await request(app).get(`/api/projects/${id}`).expect(200);
    assert.equal(publicDetailsAfterRejection.body.project.name, "Published project version");
    assert.equal("companyRegistrationNumber" in publicDetailsAfterRejection.body.project, false);
    const ownerProjects = await request(app).get("/api/project-desk/projects").set("x-test-user-id", ownerId).expect(200);
    assert.equal(ownerProjects.body.items.find((item: { id: string }) => item.id === id).reviewReason, "The revised listing is still incomplete.");
  } finally {
    await db.delete(inAppNotifications).where(eq(inAppNotifications.clerkUserId, ownerId));
    await db.delete(adminActivity).where(eq(adminActivity.actorUserId, adminId));
    await db.delete(projects).where(eq(projects.id, id));
    await db.delete(appUsers).where(eq(appUsers.clerkUserId, adminId));
    await db.delete(appUsers).where(eq(appUsers.clerkUserId, ownerId));
  }
});

test("approved project PDF links remain available when obsolete enablement is off", async () => {
  const ownerId = `document_owner_${randomUUID()}`;
  const id = randomUUID();
  const document = {
    id: randomUUID(),
    fileName: "audit-report.pdf",
    objectPath: `/objects/projects/${id}/audit-report`,
    size: 2048,
  };
  const previousFetch = globalThis.fetch;
  const previousPrivateDirectory = process.env.PRIVATE_OBJECT_DIR;
  process.env.PRIVATE_OBJECT_DIR = "/private";
  globalThis.fetch = (async (input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === "http://127.0.0.1:1106/object-storage/signed-object-url") {
      return new Response(JSON.stringify({ signed_url: "https://storage.example.test/short-lived-pdf" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error("Unexpected storage request.");
  }) as typeof fetch;
  const app = express();
  app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
  app.use(express.json());
  app.use(authForTests());
  app.use("/api", publicProjectDeskRouter);
  app.use(errorHandler);
  try {
    await db.insert(appUsers).values({ clerkUserId: ownerId, role: "project_owner", emailVerifiedAt: new Date() });
    const snapshot = {
      name: "Document Test Project",
      description: "A project used to verify public PDF links.",
      companyName: null,
      category: null,
      logoPath: null,
      bannerPath: null,
      projectImages: [],
      projectDocuments: [document],
      tokenName: "Document Token",
      tokenSymbol: "DOC",
      tokenDetails: "Document token details.",
      tokenDeployed: false,
      tokenContractAddress: null,
      network: "Ethereum",
      smartContractDetails: "No deployed contract.",
      website: "https://documents.example.test",
      documentationUrl: null,
      socialLinks: [],
      additionalInformation: null,
    };
    await db.insert(projects).values({
      id,
      ownerUserId: ownerId,
      ...snapshot,
      status: "approved",
      isEnabled: true,
      isPubliclyVisible: true,
      publishedSnapshot: snapshot,
    });
    const publicPdf = await request(app).get(`/api/projects/${id}/documents/0`).expect(302);
    assert.equal(publicPdf.headers.location, "https://storage.example.test/short-lived-pdf");

    await db.update(projects).set({ isEnabled: false }).where(eq(projects.id, id));
    await request(app).get(`/api/projects/${id}/documents/0`).expect(302);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousPrivateDirectory === undefined) delete process.env.PRIVATE_OBJECT_DIR;
    else process.env.PRIVATE_OBJECT_DIR = previousPrivateDirectory;
    await db.delete(projects).where(eq(projects.id, id));
    await db.delete(appUsers).where(eq(appUsers.clerkUserId, ownerId));
  }
});

test("Admin project listing settings, verification stages, and edit history are persisted", async () => {
  const adminId = `listing_admin_${randomUUID()}`;
  const ownerId = `listing_owner_${randomUUID()}`;
  const projectId = randomUUID();
  const verificationProjectId = randomUUID();
  const [settingsBefore] = await db.select().from(platformSettings).where(eq(platformSettings.id, "primary")).limit(1);
  const app = express();
  app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
  app.use(express.json());
  app.use(authForTests());
  app.use("/api", adminProjectDeskRouter);
  app.use("/api", ownerProjectDeskRouter);
  app.use(errorHandler);

  try {
    await db.insert(appUsers).values([
      { clerkUserId: adminId, role: "admin", email: "listing-admin@example.test" },
      { clerkUserId: ownerId, role: "project_owner", email: "listing-owner@example.test", emailVerifiedAt: new Date() },
    ]);
    await db.insert(projects).values([
      {
        id: projectId,
        ownerUserId: ownerId,
        name: "History Fixture",
        description: "Initial project details.",
        tokenName: "History Token",
        tokenSymbol: "HIST",
        tokenDetails: "Initial token details.",
        network: "Ethereum",
        smartContractDetails: "No contract configured.",
        website: "https://history.example.test",
        status: "draft",
      },
      {
        id: verificationProjectId,
        ownerUserId: ownerId,
        name: "Verification Fixture",
        description: "A submitted listing.",
        tokenName: "Verification Token",
        tokenSymbol: "VERIFY",
        tokenDetails: "Verification token details.",
        network: "Ethereum",
        smartContractDetails: "No contract configured.",
        website: "https://verification.example.test",
        status: "review_pending",
      },
    ]);

    const initialSettings = await request(app)
      .get("/api/admin/project-desk/listing-settings")
      .set({ "x-test-user-id": adminId })
      .expect(200);
    assert.equal(typeof initialSettings.body.maxDocumentSizeBytes, "number");

    const updatedSettings = await request(app)
      .put("/api/admin/project-desk/listing-settings")
      .set({ "x-test-user-id": adminId })
      .send({ maxDocumentSizeBytes: 30 * 1024 * 1024, requiredDocuments: ["whitepaper", "roadmap"] })
      .expect(200);
    assert.equal(updatedSettings.body.maxDocumentSizeBytes, 30 * 1024 * 1024);
    assert.deepEqual(updatedSettings.body.requiredDocuments, ["whitepaper", "roadmap"]);

    const ownerSettings = await request(app)
      .get("/api/project-desk/listing-settings")
      .set({ "x-test-user-id": ownerId })
      .expect(200);
    assert.equal(ownerSettings.body.maxDocumentSizeBytes, 30 * 1024 * 1024);
    assert.deepEqual(ownerSettings.body.requiredDocuments, ["whitepaper", "roadmap"]);

    const verification = await request(app)
      .patch(`/api/admin/project-desk/projects/${verificationProjectId}/review-stage`)
      .set({ "x-test-user-id": adminId })
      .send({ reviewStage: "under_verification" })
      .expect(200);
    assert.equal(verification.body.status, "review_pending");
    assert.equal(verification.body.reviewStage, "under_verification");

    await request(app)
      .patch(`/api/admin/project-desk/projects/${projectId}`)
      .set({ "x-test-user-id": adminId })
      .send({
        name: "History Fixture Updated",
        description: "Updated project details.",
        companyName: "Example Company",
        companyRegistrationCountry: "IN",
        companyRegistrationNumber: "PRIVATE-REG",
        companyWebsite: "https://company.example.test",
        companyProfile: "A test company profile.",
        category: "Infrastructure",
        projectType: "Protocol",
        projectLaunchInfo: "Launching in 2027.",
        aboutProject: "About this project.",
        projectVision: "Build reliable infrastructure.",
        projectMission: "Serve project users.",
        problemBeingSolved: "A test problem.",
        projectSolution: "A test solution.",
        mainFeatures: "Feature one; feature two.",
        productUtility: "A test product.",
        ecosystemInformation: "A test ecosystem.",
        developmentStage: "Testnet",
        targetAudience: "Developers",
        logoPath: null,
        bannerPath: null,
        tokenLogoPath: null,
        projectImages: [],
        projectDocuments: [],
        tokenName: "History Token",
        tokenSymbol: "HIST",
        tokenDetails: "Updated token details.",
        tokenTotalSupply: "1000000",
        tokenUtility: "Governance",
        tokenDistribution: "Community allocation",
        tokenLaunchInfo: "No launch date announced.",
        tokenDeployed: false,
        tokenContractAddress: null,
        network: "Ethereum",
        smartContractDetails: "No contract configured.",
        website: "https://history.example.test",
        documentationUrl: null,
        socialLinks: [],
        ownerRepresentativeName: "Project Representative",
        ownerContactEmail: "listing-owner@example.test",
        ownerTelegramHandle: "@listingowner",
        additionalInformation: "Additional public details.",
      })
      .expect(200);

    const history = await request(app)
      .get(`/api/admin/project-desk/projects/${projectId}/history`)
      .set({ "x-test-user-id": adminId })
      .expect(200);
    assert.equal(history.body.items.length, 1);
    assert.equal(history.body.items[0].version, 2);
    assert.equal(history.body.items[0].beforeSnapshot.name, "History Fixture");
    assert.equal(history.body.items[0].afterSnapshot.name, "History Fixture Updated");
  } finally {
    await db.delete(projectStatusHistory).where(inArray(projectStatusHistory.projectId, [projectId, verificationProjectId]));
    await db.delete(projectRevisionHistory).where(inArray(projectRevisionHistory.projectId, [projectId, verificationProjectId]));
    await db.delete(adminActivity).where(eq(adminActivity.actorUserId, adminId));
    await db.delete(inAppNotifications).where(eq(inAppNotifications.clerkUserId, ownerId));
    await db.delete(projects).where(inArray(projects.id, [projectId, verificationProjectId]));
    if (settingsBefore) {
      await db.update(platformSettings).set({
        projectDocumentMaxBytes: settingsBefore.projectDocumentMaxBytes,
        projectRequiredDocuments: settingsBefore.projectRequiredDocuments,
        updatedBy: settingsBefore.updatedBy,
        updatedAt: settingsBefore.updatedAt,
      }).where(eq(platformSettings.id, "primary"));
    } else {
      await db.delete(platformSettings).where(eq(platformSettings.id, "primary"));
    }
    await db.delete(appUsers).where(inArray(appUsers.clerkUserId, [adminId, ownerId]));
  }
});

test("unified project management lists pending records, ranks categories and archives without orphaning campaigns", async () => {
  const adminId = `management_admin_${randomUUID()}`;
  const ownerId = `management_owner_${randomUUID()}`;
  const ids = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const [projectA, projectB, pendingProject, rejectedProject] = ids;
  const campaignId = randomUUID();
  const existingProjectRanks = await db.select({
    id: projects.id,
    displayOrder: projects.displayOrder,
    updatedAt: projects.updatedAt,
  }).from(projects).where(and(eq(projects.status, "approved"), isNull(projects.deletedAt)));
  const app = express();
  app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
  app.use(express.json());
  app.use(authForTests());
  app.use("/api", ownerProjectDeskRouter);
  app.use("/api", adminProjectDeskRouter);
  app.use("/api", publicProjectDeskRouter);
  app.use("/api", discoveryProjectDeskRouter);
  app.use(errorHandler);
  const adminHeader = { "x-test-user-id": adminId };

  try {
    await db.insert(appUsers).values([
      { clerkUserId: adminId, role: "admin" },
      { clerkUserId: ownerId, role: "project_owner", email: `management-${randomUUID()}@example.test`, emailVerifiedAt: new Date() },
    ]);
    const makeProject = (id: string, name: string, status: Project["status"], extra: Partial<Project> = {}) => ({
      id,
      ownerUserId: ownerId,
      name,
      description: `${name} is an isolated fixture for the unified project management test.`,
      tokenName: "Management Token",
      tokenSymbol: "MGT",
      tokenDetails: "A test token record.",
      tokenContractAddress: null,
      network: "Ethereum",
      smartContractDetails: "No deployed contract.",
      website: "https://management.example.test",
      status,
      isEnabled: false,
      isPubliclyVisible: status === "approved",
      ...extra,
    });
    await db.insert(projects).values([
      makeProject(projectA, "Manual Ranking Project", "approved"),
      makeProject(projectB, "Second Upcoming Project", "approved", { projectStatusOverride: "upcoming", displayOrder: 1 }),
      makeProject(pendingProject, "Pending Must Stay Private", "review_pending", { isEnabled: true, isPubliclyVisible: true }),
      makeProject(rejectedProject, "Rejected Must Stay Private", "rejected", { isEnabled: true, isPubliclyVisible: true }),
    ]);
    await db.insert(projectCampaigns).values({
      id: campaignId,
      projectId: projectA,
      ownerUserId: ownerId,
      name: "Schedule Fixture",
      description: "A configured schedule used for project category resolution.",
      startsAt: new Date("2030-01-01T00:00:00.000Z"),
      endsAt: new Date("2030-02-01T00:00:00.000Z"),
      network: "Ethereum",
      tokenSymbol: "MGT",
      tasks: [],
      referralRewardAmount: "0",
      tokenDistributionDetails: "No distribution in this test.",
      gasPayer: "project_owner",
      status: "draft",
      isEnabled: false,
    });

    const pendingAdminList = await request(app).get("/api/admin/project-desk/projects").set(adminHeader).expect(200);
    assert.equal(pendingAdminList.body.items.filter((item: { status: string }) => item.status === "review_pending").some((item: { id: string }) => item.id === pendingProject), true);
    assert.equal(pendingAdminList.body.items.find((item: { id: string }) => item.id === projectA).projectStatus, "inactive");
    const initialPublicList = await request(app).get("/api/projects").expect(200);
    assert.ok(initialPublicList.body.items.some((item: { id: string }) => item.id === projectA));
    assert.ok(initialPublicList.body.items.some((item: { id: string }) => item.id === projectB));
    assert.ok(!initialPublicList.body.items.some((item: { id: string }) => ids.includes(item.id) && item.id !== projectA && item.id !== projectB));

    const edited = await request(app)
      .patch(`/api/admin/project-desk/projects/${projectA}`)
      .set(adminHeader)
      .send({
        name: "Admin Edited Ranking Project",
        description: "Admin edits update the approved profile without a second publication action.",
        companyName: null,
        category: null,
        logoPath: null,
        bannerPath: null,
        projectImages: [],
        projectDocuments: [],
        tokenName: "Management Token",
        tokenSymbol: "MGT",
        tokenDetails: "A test token record.",
        tokenDeployed: false,
        tokenContractAddress: null,
        network: "Ethereum",
        smartContractDetails: "No deployed contract.",
        website: "https://management.example.test",
        documentationUrl: null,
        socialLinks: [],
        ownerRepresentativeName: null,
        ownerContactEmail: null,
        ownerTelegramHandle: null,
        additionalInformation: null,
      })
      .expect(200);
    assert.equal(edited.body.status, "approved");
    const editedPublicList = await request(app).get("/api/projects").expect(200);
    assert.ok(editedPublicList.body.items.some((item: { id: string; name: string }) => item.id === projectA && item.name === "Admin Edited Ranking Project"));

    await request(app)
      .patch(`/api/admin/project-desk/projects/${projectA}/management`)
      .set(adminHeader)
      .send({ projectStatusOverride: "upcoming", inactiveReason: null, displayOrder: 1, statusChangeReason: "Confirmed schedule dates." })
      .expect(200);
    const rankedList = await request(app).get("/api/projects").expect(200);
    const rankedUpcoming = rankedList.body.items.filter((item: { id: string; projectStatus: string }) => [projectA, projectB].includes(item.id) && item.projectStatus === "upcoming");
    assert.deepEqual(rankedUpcoming.map((item: { id: string }) => item.id), [projectA, projectB]);
    assert.equal(rankedUpcoming[0]?.displayOrder, 1);
    assert.ok((rankedUpcoming[1]?.displayOrder ?? 0) > (rankedUpcoming[0]?.displayOrder ?? 0));

    const inactive = await request(app)
      .patch(`/api/admin/project-desk/projects/${projectA}/management`)
      .set(adminHeader)
      .send({ projectStatusOverride: "inactive", inactiveReason: "Paused for a scheduled maintenance window.", displayOrder: 1, statusChangeReason: "Paused for a scheduled maintenance window." })
      .expect(200);
    assert.equal(inactive.body.projectStatus, "inactive");
    assert.equal(inactive.body.inactiveReason, "Paused for a scheduled maintenance window.");
    const publicAfterPause = await request(app).get("/api/projects").expect(200);
    const publicInactive = publicAfterPause.body.items.find((item: { id: string }) => item.id === projectA);
    assert.equal(publicInactive.projectStatus, "inactive");
    assert.equal(publicInactive.inactiveReason, "Paused for a scheduled maintenance window.");
    const projectHistory = await db.select().from(projectStatusHistory).where(eq(projectStatusHistory.projectId, projectA));
    assert.equal(projectHistory.length, 2);
    assert.deepEqual(projectHistory.map((item) => item.nextStatus), ["upcoming", "inactive"]);
    const adminHistory = await request(app)
      .get(`/api/admin/project-desk/projects/${projectA}/status-history`)
      .set(adminHeader)
      .expect(200);
    assert.deepEqual(adminHistory.body.items.map((item: { nextStatus: string }) => item.nextStatus), ["inactive", "upcoming"]);
    assert.deepEqual(adminHistory.body.items.map((item: { reason: string }) => item.reason), [
      "Paused for a scheduled maintenance window.",
      "Confirmed schedule dates.",
    ]);
    await request(app)
      .get(`/api/admin/project-desk/projects/${projectA}/status-history`)
      .set({ "x-test-user-id": ownerId })
      .expect(403);

    await request(app)
      .delete(`/api/admin/project-desk/projects/${projectA}/management`)
      .set(adminHeader)
      .expect(200);
    const afterArchive = await request(app).get("/api/projects").expect(200);
    assert.ok(!afterArchive.body.items.some((item: { id: string }) => item.id === projectA));
    assert.equal((await db.select().from(projectCampaigns).where(eq(projectCampaigns.id, campaignId))).length, 1);
    assert.equal((await db.select().from(projectStatusHistory).where(eq(projectStatusHistory.projectId, projectA))).some((item) => item.nextStatus === "deleted"), true);
    await request(app).get("/api/admin/project-desk/projects").set({ "x-test-user-id": ownerId }).expect(403);
  } finally {
    await db.delete(projectStatusHistory).where(inArray(projectStatusHistory.projectId, ids));
    await db.delete(projectRevisionHistory).where(inArray(projectRevisionHistory.projectId, ids));
    await db.delete(adminActivity).where(eq(adminActivity.actorUserId, adminId));
    await db.delete(projectCampaigns).where(eq(projectCampaigns.id, campaignId));
    await db.delete(projects).where(inArray(projects.id, ids));
    for (const original of existingProjectRanks) {
      await db.update(projects).set({ displayOrder: original.displayOrder, updatedAt: original.updatedAt })
        .where(eq(projects.id, original.id));
    }
    await db.delete(appUsers).where(inArray(appUsers.clerkUserId, [adminId, ownerId]));
  }
});

test("campaign record responses include dynamic discovery state and order fields", () => {
  const campaign = {
    id: projectId,
    projectId,
    name: "Launch Rewards",
    description: "Complete these campaign tasks for possible token rewards.",
    startsAt: new Date("2026-12-01T00:00:00.000Z"),
    endsAt: new Date("2026-12-31T00:00:00.000Z"),
    network: "Ethereum",
    airdropType: "mainnet",
    campaignContractAddress: null,
    tasks: [],
    referralRewardAmount: "0",
    promotionTarget: null,
    referralRewardDetails: null,
    tokenDistributionDetails: "Rewards are distributed after campaign review.",
    gasPayer: "project_owner",
    status: "approved",
    isEnabled: true,
    isLocked: false,
    statusOverride: null,
    isPinned: false,
    displayOrder: 0,
    adminLabels: [],
    reviewReason: null,
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
  } as unknown as Parameters<typeof campaignRecord>[0];
  assert.equal(ListMyProjectCampaignsResponse.safeParse({ items: [campaignRecord(campaign)] }).success, true);
});

test("campaigns require at least one task with a valid reward", () => {
  const campaign = {
    name: "Launch Rewards",
    description: "Complete campaign actions to qualify for the token reward.",
    startsAt: "2030-01-01T00:00:00.000Z",
    endsAt: "2030-02-01T00:00:00.000Z",
    network: "Ethereum",
    airdropType: "mainnet",
    referralRewardAmount: "0",
    promotionTarget: 100,
    tasks: [],
    tokenDistributionDetails: "Rewards are delivered after the campaign review.",
    gasPayer: "project_owner",
  };
  assert.equal(CreateProjectCampaignBody.safeParse(campaign).success, false);
  assert.equal(CreateProjectCampaignBody.safeParse({
    ...campaign,
    gasPayer: "user",
    tasks: [{ type: "other", name: "Follow project", instructions: "Follow the official project account.", url: "https://example.com/follow", rewardAmount: "12.5", required: true }],
    referralRewardDetails: "No referral rewards are offered.",
  }).success, true);
  assert.equal(CreateProjectCampaignBody.safeParse({
    ...campaign,
    gasPayer: "user",
    tasks: [{ type: "other", name: "Follow project", instructions: "Follow the official project account.", url: "https://example.com/follow", rewardAmount: "-1", required: true }],
    referralRewardDetails: "No referral rewards are offered.",
  }).success, false);
  assert.equal(CreateProjectCampaignBody.safeParse({
    ...campaign,
    gasPayer: "user",
    tasks: [{ type: "other", name: "Follow project", instructions: "Follow the official project account.", url: "https://example.com/follow", rewardAmount: "1", required: true }],
  }).success, true);
  assert.equal(CreateProjectCampaignBody.safeParse({
    ...campaign,
    tasks: [{ type: "other", name: "Follow project", instructions: "Follow the official project account.", url: "https://example.com/follow", rewardAmount: "1", required: true }],
  }).success, false);
  assert.equal(AdminUpdateProjectCampaignBody.safeParse({ gasPayer: "project_owner" }).success, false);
  assert.equal(CreateProjectCampaignBody.safeParse({
    ...campaign,
    referralRewardAmount: undefined,
    tasks: [{ type: "other", name: "Follow project", instructions: "Follow the official project account.", url: "https://example.com/follow", rewardAmount: "1", required: true }],
  }).success, false);
});

test("Admin campaign updates accept independent sections while validating supplied fields", () => {
  assert.equal(AdminUpdateProjectCampaignBody.safeParse({ name: "Updated campaign name" }).success, true);
  assert.equal(AdminUpdateProjectCampaignBody.safeParse({
    tasks: [{
      id: "12c3106f-229d-4ad8-ae4f-2b36cb3f4558",
      type: "telegram_channel",
      name: "Join Telegram",
      instructions: "Join the official channel.",
      url: "https://t.me/example",
      rewardAmount: "0.125",
      required: true,
    }],
  }).success, true);
  assert.equal(AdminUpdateProjectCampaignBody.safeParse({ referralRewardAmount: "12.5" }).success, true);
  assert.equal(AdminUpdateProjectCampaignBody.safeParse({ tasks: [] }).success, false);
  assert.equal(AdminUpdateProjectCampaignBody.safeParse({ referralRewardAmount: "-2" }).success, false);
});

test("Admin campaign edits save sections independently, retain task IDs and protect recorded participation", async () => {
  const adminId = `campaign_admin_${randomUUID()}`;
  const ownerId = `campaign_owner_${randomUUID()}`;
  const campaignId = randomUUID();
  const projectId = randomUUID();
  const taskId = randomUUID();
  const app = express();
  app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
  app.use(express.json());
  app.use(authForTests());
  app.use("/api", adminProjectDeskRouter);
  app.use(errorHandler);

  const firstTask = {
    id: taskId,
    type: "telegram_channel" as const,
    name: "Join Telegram",
    instructions: "Join the official campaign channel.",
    url: "https://t.me/example",
    rewardAmount: "0.125",
    required: true,
  };
  const secondTask = {
    type: "x" as const,
    name: "Follow the project",
    instructions: "Follow the official project account and read the campaign post.",
    url: "https://x.com/example",
    rewardAmount: "3",
    required: true,
  };
  const adminHeader = { "x-test-user-id": adminId };

  try {
    await db.insert(appUsers).values([
      { clerkUserId: adminId, role: "admin" },
      { clerkUserId: ownerId, role: "user" },
    ]);
    await db.insert(projects).values({
      id: projectId,
      ownerUserId: ownerId,
      name: "Campaign edit fixture",
      description: "An isolated project fixture used to test campaign edits.",
      tokenName: "Fixture Token",
      tokenSymbol: "PROJECT",
      tokenDetails: "Fixture token information.",
      tokenContractAddress: "0x1234567890abcdef",
      network: "Ethereum",
      smartContractDetails: "Fixture contract information.",
      website: "https://example.test",
      status: "approved",
      isEnabled: true,
    });
    await db.insert(projectCampaigns).values({
      id: campaignId,
      projectId,
      ownerUserId: ownerId,
      name: "Original campaign",
      description: "Existing campaign details that are not part of a small title edit.",
      startsAt: new Date("2035-01-01T00:00:00.000Z"),
      endsAt: new Date("2035-02-01T00:00:00.000Z"),
      network: "Ethereum",
      airdropType: null,
      tokenSymbol: "LEGACY",
      tasks: [firstTask],
      referralRewardAmount: "25",
      referralRewardDetails: "Existing referral notes.",
      tokenDistributionDetails: "Existing allocation and delivery terms.",
      gasPayer: "user",
      status: "approved",
      isEnabled: true,
    });

    const emptySave = await request(app)
      .patch(`/api/admin/project-desk/campaigns/${campaignId}`)
      .set(adminHeader)
      .send({})
      .expect(400);
    assert.equal(emptySave.body.error.code, "INVALID_CAMPAIGN");

    const informationSave = await request(app)
      .patch(`/api/admin/project-desk/campaigns/${campaignId}`)
      .set(adminHeader)
      .send({ name: "Updated campaign title" })
      .expect((response) => assert.equal(response.status, 200, JSON.stringify(response.body)));
    assert.equal(informationSave.body.name, "Updated campaign title");
    assert.equal(informationSave.body.airdropType, null);
    assert.equal(informationSave.body.tasks[0].id, taskId);
    const persistedAfterInformationSave = await db.select().from(projectCampaigns)
      .where(eq(projectCampaigns.id, campaignId)).limit(1);
    assert.equal(persistedAfterInformationSave[0]?.tokenSymbol, "LEGACY");
    assert.equal(persistedAfterInformationSave[0]?.airdropType, null);

    const taskSave = await request(app)
      .patch(`/api/admin/project-desk/campaigns/${campaignId}`)
      .set(adminHeader)
      .send({ tasks: [{ ...firstTask, name: "Join the updated Telegram" }, secondTask] })
      .expect(200);
    assert.equal(taskSave.body.tasks.length, 2);
    assert.equal(taskSave.body.tasks[0].id, taskId);
    assert.notEqual(taskSave.body.tasks[1].id, taskId);

    await db.insert(campaignTaskCompletions).values({
      campaignId,
      userClerkId: ownerId,
      taskId,
      verificationStatus: "verified",
    });
    const unrelatedTaskDeletion = await request(app)
      .patch(`/api/admin/project-desk/campaigns/${campaignId}`)
      .set(adminHeader)
      .send({ tasks: [taskSave.body.tasks[0]] })
      .expect(200);
    assert.equal(unrelatedTaskDeletion.body.tasks.length, 1);
    assert.equal(unrelatedTaskDeletion.body.tasks[0].id, taskId);

    const taskReAdd = await request(app)
      .patch(`/api/admin/project-desk/campaigns/${campaignId}`)
      .set(adminHeader)
      .send({ tasks: [unrelatedTaskDeletion.body.tasks[0], secondTask] })
      .expect(200);
    assert.equal(taskReAdd.body.tasks.length, 2);
    assert.equal(taskReAdd.body.tasks[0].id, taskId);
    const readdedTaskId = taskReAdd.body.tasks[1].id as string;

    const rewardSave = await request(app)
      .patch(`/api/admin/project-desk/campaigns/${campaignId}`)
      .set(adminHeader)
      .send({ referralRewardAmount: "30" })
      .expect(200);
    assert.equal(rewardSave.body.referralRewardAmount, "30.000000000000000000");
    assert.equal(rewardSave.body.tasks[0].id, taskId);

    const changedTaskReward = [
      { ...taskReAdd.body.tasks[0], rewardAmount: "9" },
      taskReAdd.body.tasks[1],
    ];
    const protectedRewardEdit = await request(app)
      .patch(`/api/admin/project-desk/campaigns/${campaignId}`)
      .set(adminHeader)
      .send({ tasks: changedTaskReward })
      .expect(409);
    assert.equal(protectedRewardEdit.body.error.code, "CAMPAIGN_TASK_HAS_PARTICIPATION");

    const protectedDeletion = await request(app)
      .patch(`/api/admin/project-desk/campaigns/${campaignId}`)
      .set(adminHeader)
      .send({ tasks: [taskReAdd.body.tasks[1]] })
      .expect(409);
    assert.equal(protectedDeletion.body.error.code, "CAMPAIGN_TASK_HAS_PARTICIPATION");

    const beforeDelete = await db.select().from(projectCampaigns).where(eq(projectCampaigns.id, campaignId)).limit(1);
    assert.equal(beforeDelete[0]?.tasks.length, 2);
    assert.equal(beforeDelete[0]?.tasks[0]?.id, taskId);
    assert.equal(beforeDelete[0]?.tasks[0]?.rewardAmount, "0.125");
    assert.equal(beforeDelete[0]?.referralRewardAmount, "30.000000000000000000");

    await db.delete(campaignTaskCompletions).where(eq(campaignTaskCompletions.campaignId, campaignId));
    const deletionSave = await request(app)
      .patch(`/api/admin/project-desk/campaigns/${campaignId}`)
      .set(adminHeader)
      .send({ tasks: [taskReAdd.body.tasks[1]] })
      .expect(200);
    assert.deepEqual(deletionSave.body.tasks.map((task: { id: string }) => task.id), [readdedTaskId]);

    const reopened = await request(app)
      .get("/api/admin/project-desk/campaigns")
      .set(adminHeader)
      .expect(200);
    const reopenedCampaign = reopened.body.items.find((item: { id: string }) => item.id === campaignId);
    assert.equal(reopenedCampaign.name, "Updated campaign title");
    assert.equal(reopenedCampaign.tasks.length, 1);
    assert.equal(reopenedCampaign.tasks[0].id, readdedTaskId);
    assert.equal(reopenedCampaign.referralRewardAmount, "30.000000000000000000");
    assert.equal(reopenedCampaign.publicDiscoveryStatus, "upcoming");
  } finally {
    await db.delete(campaignTaskCompletions).where(eq(campaignTaskCompletions.campaignId, campaignId));
    await db.delete(adminActivity).where(eq(adminActivity.actorUserId, adminId));
    await db.delete(projectCampaigns).where(eq(projectCampaigns.id, campaignId));
    await db.delete(projects).where(eq(projects.id, projectId));
    await db.delete(appUsers).where(eq(appUsers.clerkUserId, adminId));
    await db.delete(appUsers).where(eq(appUsers.clerkUserId, ownerId));
  }
});

test("project approval controls visibility while status, rank and campaign review remain independent", async () => {
  const adminId = `visibility_admin_${randomUUID()}`;
  const ownerId = `visibility_owner_${randomUUID()}`;
  const ownerEmail = `visibility-owner-${randomUUID()}@example.test`;
  const projectId = randomUUID();
  const app = express();
  app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
  app.use(express.json());
  app.use(authForTests());
  app.use("/api", ownerProjectDeskRouter);
  app.use("/api", adminProjectDeskRouter);
  app.use("/api", publicProjectDeskRouter);
  app.use("/api", discoveryProjectDeskRouter);
  app.use(errorHandler);

  const adminHeader = { "x-test-user-id": adminId };
  const ownerHeader = { "x-test-user-id": ownerId };
  const projectSnapshot = {
    name: "Visibility Fixture Project",
    description: "A real published project profile for publication workflow tests.",
    companyName: "Visibility Test Company",
    category: "Infrastructure",
    logoPath: null,
    bannerPath: null,
    projectImages: [],
    tokenName: "Visibility Token",
    tokenSymbol: "VST",
    tokenDetails: "Test token details.",
    tokenContractAddress: "0x1234567890abcdef",
    network: "Ethereum",
    smartContractDetails: "Test contract details.",
    website: "https://example.test",
    documentationUrl: null,
    socialLinks: [],
    additionalInformation: null,
  };

  try {
    await db.insert(appUsers).values([
      { clerkUserId: adminId, role: "admin" },
      { clerkUserId: ownerId, role: "project_owner", email: ownerEmail, emailVerifiedAt: new Date() },
    ]);
    await db.insert(projects).values({
      id: projectId,
      ownerUserId: ownerId,
      ...projectSnapshot,
      status: "approved",
      isEnabled: false,
      isPubliclyVisible: true,
      version: 1,
      approvedVersion: 1,
      publishedSnapshot: projectSnapshot,
    });

    const adminProjects = await request(app)
      .get("/api/admin/project-desk/projects")
      .set(adminHeader)
      .expect(200);
    const adminProject = adminProjects.body.items.find((item: { id: string }) => item.id === projectId);
    assert.equal(adminProject.ownerEmail, ownerEmail);
    assert.equal(adminProject.isArchived, false);
    assert.equal("isEnabled" in adminProject, false);
    assert.equal("isPubliclyVisible" in adminProject, false);
    assert.equal("hasPublishedSnapshot" in adminProject, false);
    await request(app)
      .get("/api/admin/project-desk/projects")
      .set(ownerHeader)
      .expect(403);

    await db.execute(sql`
      UPDATE projects
      SET updated_at = TIMESTAMPTZ '2040-01-01 00:00:00.123456+00'
      WHERE id = ${projectId}
    `);

    const initialProjects = await request(app).get("/api/projects").expect(200);
    assert.ok(initialProjects.body.items.some((item: { id: string; campaigns: unknown[] }) => item.id === projectId && item.campaigns.length === 0));
    const initialDetail = await request(app).get(`/api/projects/${projectId}`).expect(200);
    assert.equal(initialDetail.body.project.id, projectId);
    assert.deepEqual(initialDetail.body.campaigns, []);

    const managedProject = await request(app)
      .patch(`/api/admin/project-desk/projects/${projectId}/management`)
      .set(adminHeader)
      .send({ projectStatusOverride: "upcoming", inactiveReason: null, displayOrder: 1, statusChangeReason: "Owner launch schedule was reviewed." })
      .expect(200);
    assert.equal(managedProject.body.projectStatus, "upcoming");
    const stillPublicProjectList = await request(app).get("/api/projects").expect(200);
    assert.ok(stillPublicProjectList.body.items.some((item: { id: string; projectStatus: string }) => item.id === projectId && item.projectStatus === "upcoming"));
    const stillPublicProjectDetail = await request(app).get(`/api/projects/${projectId}`).expect(200);
    assert.equal(stillPublicProjectDetail.body.project.projectStatus, "upcoming");
    assert.equal("isPubliclyVisible" in stillPublicProjectDetail.body.project, false);
    await request(app)
      .patch(`/api/admin/project-desk/projects/${projectId}/controls`)
      .set(adminHeader)
      .send({ isEnabled: false })
      .expect(404);

    const createdCampaign = await request(app)
      .post(`/api/project-desk/projects/${projectId}/campaigns`)
      .set(ownerHeader)
      .send({
        name: "Eligibility Fixture Campaign",
        description: "A campaign used to verify review, publishing, and enablement.",
        startsAt: "2041-01-01T00:00:00.000Z",
        endsAt: "2041-02-01T00:00:00.000Z",
        network: "Ethereum",
        airdropType: "mainnet",
        campaignContractAddress: null,
        tasks: [{
          type: "other",
          name: "Follow project",
          instructions: "Follow the official project account.",
          url: "https://example.test/social",
          rewardAmount: "1.5",
          required: true,
        }],
        referralRewardAmount: "0",
        referralRewardDetails: null,
        promotionTarget: 100,
        tokenDistributionDetails: "The project owner distributes rewards after review.",
        gasPayer: "user",
      })
      .expect(201);
    const campaignId = createdCampaign.body.id as string;
    assert.equal(createdCampaign.body.status, "draft");
    assert.equal(createdCampaign.body.hasPublishedSnapshot, false);

    await db.execute(sql`
      UPDATE project_campaigns
      SET updated_at = TIMESTAMPTZ '2040-01-01 00:00:00.123456+00'
      WHERE id = ${campaignId}
    `);

    const blockedEnable = await request(app)
      .patch(`/api/admin/project-desk/campaigns/${campaignId}/controls`)
      .set(adminHeader)
      .send({ isEnabled: true })
      .expect(409);
    assert.equal(blockedEnable.body.error.code, "CAMPAIGN_NOT_APPROVED");

    const staleSummary = await request(app)
      .post(`/api/project-desk/campaigns/${campaignId}/submit`)
      .set(ownerHeader)
      .send({ expectedUpdatedAt: createdCampaign.body.updatedAt })
      .expect(409);
    assert.equal(staleSummary.body.error.code, "CAMPAIGN_UPDATE_CONFLICT");

    const submittedCampaign = await request(app)
      .post(`/api/project-desk/campaigns/${campaignId}/submit`)
      .set(ownerHeader)
      .send({ expectedUpdatedAt: "2040-01-01T00:00:00.123Z" })
      .expect(200);
    assert.equal(submittedCampaign.body.status, "review_pending");
    assert.equal(submittedCampaign.body.hasPublishedSnapshot, false);

    const approvedCampaign = await request(app)
      .post(`/api/admin/project-desk/campaigns/${campaignId}/review`)
      .set(adminHeader)
      .send({ decision: "approve", reason: null })
      .expect(200);
    assert.equal(approvedCampaign.body.status, "approved");
    assert.equal(approvedCampaign.body.hasPublishedSnapshot, true);
    assert.equal(approvedCampaign.body.isEnabled, true);

    const singleValueFilteredCampaigns = await request(app)
      .get("/api/discover/campaigns")
      .query({
        projectName: "Visibility Fixture Project",
        networks: "Ethereum",
        airdropTypes: "mainnet",
        categories: "Infrastructure",
        startFrom: "2040-12-01T00:00:00.000Z",
        startTo: "2041-01-31T00:00:00.000Z",
        endFrom: "2041-01-15T00:00:00.000Z",
        endTo: "2041-02-15T00:00:00.000Z",
      })
      .expect(200);
    assert.ok(singleValueFilteredCampaigns.body.items.some((item: { campaign: { id: string } }) => item.campaign.id === campaignId));
    const repeatedArrayFilteredCampaigns = await request(app)
      .get("/api/discover/campaigns")
      .query({
        networks: ["Ethereum", "Solana"],
        airdropTypes: ["mainnet", "testnet"],
        categories: ["Infrastructure", "Gaming"],
      })
      .expect(200);
    assert.ok(repeatedArrayFilteredCampaigns.body.items.some((item: { campaign: { id: string } }) => item.campaign.id === campaignId));
    const invalidDateFilter = await request(app)
      .get("/api/discover/campaigns")
      .query({ startFrom: "not-a-date" })
      .expect(400);
    assert.equal(invalidDateFilter.body.error.code, "INVALID_DISCOVERY_FILTERS");

    const statusFixtures = [
      { name: "Running Fixture Campaign", status: "running", startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 60_000), statusOverride: null },
      { name: "Inactive Fixture Campaign", status: "inactive", startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 60_000), statusOverride: "inactive" },
      { name: "Completed Fixture Campaign", status: "complete", startsAt: new Date(Date.now() - 120_000), endsAt: new Date(Date.now() - 60_000), statusOverride: null },
    ] as const;
    await db.insert(projectCampaigns).values(statusFixtures.map((fixture) => {
      const id = randomUUID();
      const snapshot = {
        name: fixture.name,
        description: "A status fixture used to verify public discovery filters.",
        startsAt: fixture.startsAt.toISOString(),
        endsAt: fixture.endsAt.toISOString(),
        network: "Ethereum",
        airdropType: "mainnet",
        campaignContractAddress: null,
        tasks: createdCampaign.body.tasks,
        referralRewardAmount: "0",
        referralRewardDetails: null,
        tokenDistributionDetails: "The project owner distributes rewards after review.",
        gasPayer: "project_owner",
      };
      return {
        id,
        projectId,
        ownerUserId: ownerId,
        name: fixture.name,
        description: snapshot.description,
        startsAt: fixture.startsAt,
        endsAt: fixture.endsAt,
        network: "Ethereum",
        airdropType: "mainnet",
        tokenSymbol: "VST",
        tasks: createdCampaign.body.tasks,
        referralRewardAmount: "0",
        referralRewardDetails: null,
        tokenDistributionDetails: snapshot.tokenDistributionDetails,
        gasPayer: "project_owner" as const,
        status: "approved" as const,
        isEnabled: true,
        statusOverride: fixture.statusOverride,
        publishedSnapshot: snapshot,
      };
    }));

    const publishedList = await request(app).get("/api/projects").expect(200);
    const publishedProject = publishedList.body.items.find((item: { id: string }) => item.id === projectId);
    assert.equal(publishedProject.campaigns[0].id, campaignId);
    assert.equal(publishedProject.campaigns[0].name, "Eligibility Fixture Campaign");
    assert.equal(publishedProject.campaigns[0].tokenSymbol, "VST");
    const upcoming = await request(app)
      .get("/api/discover/campaigns")
      .query({ status: "upcoming", projectName: "Visibility Fixture Project", page: 1, pageSize: 12 })
      .expect(200);
    assert.ok(upcoming.body.items.some((item: { campaign: { id: string } }) => item.campaign.id === campaignId));
    for (const status of ["running", "inactive", "complete"] as const) {
      const response = await request(app)
        .get("/api/discover/campaigns")
        .query({ status, projectName: "Visibility Fixture Project", page: 1, pageSize: 12 })
        .expect(200);
      assert.ok(response.body.items.some((item: { campaign: { name: string; discoveryStatus: string } }) => item.campaign.discoveryStatus === status));
    }
    const publishedDetail = await request(app).get(`/api/projects/${projectId}`).expect(200);
    assert.ok(publishedDetail.body.campaigns.some((item: { campaign: { id: string } }) => item.campaign.id === campaignId));

    await request(app)
      .patch(`/api/admin/project-desk/campaigns/${campaignId}`)
      .set(adminHeader)
      .send({ name: "Revised campaign draft" })
      .expect(200);
    const pendingRevision = await request(app).get("/api/projects").expect(200);
    const projectWithRevision = pendingRevision.body.items.find((item: { id: string }) => item.id === projectId);
    const publiclyRetainedCampaign = projectWithRevision.campaigns.find((item: { id: string }) => item.id === campaignId);
    assert.equal(publiclyRetainedCampaign.name, "Eligibility Fixture Campaign");
    assert.equal(publiclyRetainedCampaign.tasks[0].name, "Follow project");

    await request(app)
      .patch(`/api/admin/project-desk/campaigns/${campaignId}/controls`)
      .set(adminHeader)
      .send({ isEnabled: false })
      .expect(200);
    const disabledCampaignList = await request(app).get("/api/projects").expect(200);
    const projectWithDisabledCampaign = disabledCampaignList.body.items.find((item: { id: string }) => item.id === projectId);
    assert.ok(!projectWithDisabledCampaign.campaigns.some((item: { id: string }) => item.id === campaignId));
    const noUpcomingCampaign = await request(app)
      .get("/api/discover/campaigns")
      .query({ status: "upcoming", projectName: "Visibility Fixture Project", page: 1, pageSize: 12 })
      .expect(200);
    assert.ok(!noUpcomingCampaign.body.items.some((item: { campaign: { id: string } }) => item.campaign.id === campaignId));

    await request(app)
      .patch(`/api/admin/project-desk/campaigns/${campaignId}/controls`)
      .set(adminHeader)
      .send({ isEnabled: true })
      .expect(200);
    const reopenedCampaignList = await request(app).get("/api/projects").expect(200);
    const projectWithReopenedCampaign = reopenedCampaignList.body.items.find((item: { id: string }) => item.id === projectId);
    assert.ok(projectWithReopenedCampaign.campaigns.some((item: { id: string }) => item.id === campaignId));
  } finally {
    const campaignRows = await db.select({ id: projectCampaigns.id }).from(projectCampaigns)
      .where(eq(projectCampaigns.projectId, projectId));
    const campaignIds = campaignRows.map((campaign) => campaign.id);
    if (campaignIds.length) {
      await db.delete(inAppNotifications).where(eq(inAppNotifications.clerkUserId, ownerId));
      await db.delete(projectCampaigns).where(inArray(projectCampaigns.id, campaignIds));
    }
    await db.delete(projectStatusHistory).where(eq(projectStatusHistory.projectId, projectId));
    await db.delete(adminActivity).where(inArray(adminActivity.actorUserId, [adminId, ownerId]));
    await db.delete(projects).where(eq(projects.id, projectId));
    await db.delete(appUsers).where(inArray(appUsers.clerkUserId, [adminId, ownerId]));
  }
});

test("legacy campaign records remain readable when earlier drafts have no tasks", () => {
  assert.equal(CreateProjectCampaignResponse.safeParse({
    name: "Earlier draft",
    description: "A previously saved draft with no task definitions.",
    startsAt: "2030-01-01T00:00:00.000Z",
    endsAt: "2030-02-01T00:00:00.000Z",
    network: "Ethereum",
    airdropType: null,
    tasks: [],
    referralRewardAmount: "0",
    referralRewardDetails: null,
    promotionTarget: null,
    tokenDistributionDetails: "Distribution details are still being prepared.",
    gasPayer: "project_owner",
    id: "12c3106f-229d-4ad8-ae4f-2b36cb3f4558",
    projectId: "12c3106f-229d-4ad8-ae4f-2b36cb3f4558",
    status: "draft",
    isEnabled: false,
    isLocked: false,
    hasPublishedSnapshot: false,
    statusOverride: null,
    isPinned: false,
    displayOrder: 0,
    adminLabels: [],
    reviewReason: null,
    taskRewardPerParticipant: "0",
    taskTokensRequired: null,
    referralTokensRequired: null,
    totalTokenRequirement: null,
    createdAt: "2029-12-01T00:00:00.000Z",
    updatedAt: "2029-12-01T00:00:00.000Z",
  }).success, true);
});

test("official ALC campaign configuration and public response keep a fixed identity", () => {
  const campaign = {
    name: "Airdrop Launchpad",
    description: "Official Airdrop Launchpad promotional campaign configuration.",
    startsAt: "2030-01-01T00:00:00.000Z",
    endsAt: "2030-02-01T00:00:00.000Z",
    network: "Ethereum",
    airdropType: "mainnet",
    campaignContractAddress: null,
    tasks: [{
      type: "other",
      name: "Official campaign action",
      instructions: "Complete the action configured by Admin.",
      url: null,
      rewardAmount: "0",
      required: true,
    }],
    referralRewardAmount: "0",
    referralRewardDetails: null,
    tokenDistributionDetails: "Token distribution requires a configured campaign contract.",
    gasPayer: "user",
  };
  assert.equal(SaveAdminOfficialCampaignBody.safeParse({
    campaign,
    website: "",
    socialLinks: [],
  }).success, true);
  assert.equal(SaveAdminOfficialCampaignBody.safeParse({
    campaign: { ...campaign, tasks: [] },
    website: "",
    socialLinks: [],
  }).success, false);

  const publicResponse = {
    name: "Airdrop Launchpad",
    tokenSymbol: "ALC",
    campaign: null,
    isEnabled: false,
    status: "unconfigured",
    website: null,
    socialLinks: [],
    announcements: [],
  };
  assert.equal(GetOfficialCampaignResponse.safeParse(publicResponse).success, true);
  assert.equal(GetOfficialCampaignResponse.safeParse({
    ...publicResponse,
    tokenSymbol: "FAKE",
  }).success, false);
  assert.equal(GetAdminOfficialCampaignResponse.safeParse({
    name: "Airdrop Launchpad",
    tokenSymbol: "ALC",
    campaign: null,
    isEnabled: false,
    website: "",
    socialLinks: [],
    announcements: [],
  }).success, true);
});

test("published official campaign responses include discovery contract fields", () => {
  const campaignRow = {
    id: projectId,
    airdropType: "mainnet",
    isEnabled: true,
    isLocked: false,
    statusOverride: null,
    publishedSnapshot: {
      description: "Official Airdrop Launchpad campaign details.",
      startsAt: "2030-01-01T00:00:00.000Z",
      endsAt: "2030-02-01T00:00:00.000Z",
      network: "Ethereum",
      tasks: [],
      referralRewardAmount: "0",
      referralRewardDetails: null,
      tokenDistributionDetails: "Distribution details are available in the campaign.",
      gasPayer: "user",
    },
  } as unknown as ProjectCampaign;
  const campaign = publicCampaign(campaignRow, null);
  assert.equal(campaign?.airdropType, "mainnet");
  assert.equal(campaign?.discoveryStatus, "upcoming");
  assert.equal(GetOfficialCampaignResponse.safeParse({
    name: "Airdrop Launchpad",
    tokenSymbol: "ALC",
    campaign,
    isEnabled: true,
    status: "upcoming",
    website: null,
    socialLinks: [],
    announcements: [],
  }).success, true);
});

test("only Admin can initialize official campaign settings, and initialization preserves existing settings", async () => {
  const adminId = `official_init_admin_${randomUUID()}`;
  const userId = `official_init_user_${randomUUID()}`;
  const app = express();
  app.use(pinoHttp({ logger: pino({ level: "silent" }) }));
  app.use(express.json());
  app.use(authForTests());
  app.use("/api", officialCampaignRouter);
  app.use(errorHandler);
  const [before] = await db.select().from(officialCampaignSettings)
    .where(eq(officialCampaignSettings.id, "primary")).limit(1);

  try {
    await db.insert(appUsers).values([
      { clerkUserId: adminId, role: "admin" },
      { clerkUserId: userId, role: "user" },
    ]);
    await request(app).post("/api/admin/official-campaign/initialize").expect(401);
    await request(app).post("/api/admin/official-campaign/initialize")
      .set("x-test-user-id", userId).expect(403);

    const first = await request(app).post("/api/admin/official-campaign/initialize")
      .set("x-test-user-id", adminId).expect(200);
    assert.equal(first.body.name, "Airdrop Launchpad");
    assert.equal(first.body.campaign?.id ?? null, before?.campaignId ?? null);
    if (!before) {
      assert.equal(first.body.campaign, null);
      assert.equal(first.body.isEnabled, false);
    }

    await request(app).post("/api/admin/official-campaign/initialize")
      .set("x-test-user-id", adminId).expect(200);
    const [after] = await db.select().from(officialCampaignSettings)
      .where(eq(officialCampaignSettings.id, "primary")).limit(1);
    assert.ok(after);
    if (before) {
      assert.equal(after.campaignId, before.campaignId);
      assert.equal(after.website, before.website);
      assert.deepEqual(after.socialLinks, before.socialLinks);
      assert.equal(after.updatedBy, before.updatedBy);
    } else {
      assert.equal(after.campaignId, null);
      assert.equal(after.website, "");
      assert.deepEqual(after.socialLinks, []);
      assert.equal(after.updatedBy, null);
    }
  } finally {
    if (!before) {
      await db.delete(officialCampaignSettings).where(eq(officialCampaignSettings.id, "primary"));
    }
    await db.delete(appUsers).where(inArray(appUsers.clerkUserId, [adminId, userId]));
  }
});

test("uploaded media metadata accepts only bounded PNG, JPEG, and WebP images", () => {
  assert.equal(isValidProjectImageMetadata("image/png", 128), true);
  assert.equal(isValidProjectImageMetadata("image/jpeg; charset=binary", 5 * 1024 * 1024), true);
  assert.equal(isValidProjectImageMetadata("image/webp", 1), true);
  assert.equal(isValidProjectImageMetadata("text/html", 100), false);
  assert.equal(isValidProjectImageMetadata("image/png", 0), false);
  assert.equal(isValidProjectImageMetadata("image/png", 5 * 1024 * 1024 + 1), false);
});

test("project PDF uploads accept only bounded PDF files", () => {
  assert.equal(isValidProjectPdfMetadata("application/pdf", 1024), true);
  assert.equal(isValidProjectPdfMetadata("application/pdf; charset=binary", 20 * 1024 * 1024), true);
  assert.equal(isValidProjectPdfMetadata("image/png", 1024), false);
  assert.equal(isValidProjectPdfMetadata("application/pdf", 0), false);
  assert.equal(isValidProjectPdfMetadata("application/pdf", 20 * 1024 * 1024 + 1), false);
  assert.equal(isValidProjectPdfMetadata("application/pdf", 30 * 1024 * 1024, 40 * 1024 * 1024), true);
  assert.equal(isValidProjectPdfMetadata("application/pdf", 101 * 1024 * 1024, 100 * 1024 * 1024), false);
});

test("project PDF verification checks both stored size and the PDF signature", async () => {
  const previousFetch = globalThis.fetch;
  const previousPrivateDirectory = process.env.PRIVATE_OBJECT_DIR;
  process.env.PRIVATE_OBJECT_DIR = "/private";
  let fileBytes = "%PDF-1.7";
  globalThis.fetch = (async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === "http://127.0.0.1:1106/object-storage/signed-object-url") {
      return new Response(JSON.stringify({ signed_url: "https://storage.example.test/signed" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (init?.method === "HEAD") {
      return new Response(null, {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Length": String(Buffer.byteLength(fileBytes)),
        },
      });
    }
    return new Response(fileBytes, { status: 200, headers: { "Content-Type": "application/pdf" } });
  }) as typeof fetch;
  try {
    const path = `/objects/projects/${projectId}/whitepaper`;
    await verifyProjectAssetPdf(path, projectId, Buffer.byteLength(fileBytes));
    fileBytes = "notpdf!";
    await assert.rejects(
      verifyProjectAssetPdf(path, projectId, Buffer.byteLength(fileBytes)),
      /valid PDF signature/,
    );
  } finally {
    globalThis.fetch = previousFetch;
    if (previousPrivateDirectory === undefined) delete process.env.PRIVATE_OBJECT_DIR;
    else process.env.PRIVATE_OBJECT_DIR = previousPrivateDirectory;
  }
});
