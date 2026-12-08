import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type RequestHandler } from "express";
import type { ExpressRequestWithAuth } from "@clerk/express";
import pino from "pino";
import pinoHttp from "pino-http";
import request from "supertest";
import { eq, inArray, sql } from "drizzle-orm";
import {
  adminActivity,
  appUsers,
  campaignTaskCompletions,
  db,
  inAppNotifications,
  pool,
  projectCampaigns,
  projects,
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
import { campaignRecord, isCompleteProject, projectAssetPath, projectRecord } from "../src/lib/project-desk";
import { isValidProjectImageMetadata } from "../src/lib/project-asset-storage";
import { publicCampaign } from "../src/routes/project-desk/official-campaign";
import adminProjectDeskRouter from "../src/routes/project-desk/admin";
import ownerProjectDeskRouter from "../src/routes/project-desk/owner";
import publicProjectDeskRouter from "../src/routes/project-desk/public";
import discoveryProjectDeskRouter from "../src/routes/project-desk/discovery";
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

const projectId = "12c3106f-229d-4ad8-ae4f-2b36cb3f4558";
const completeProject = {
  name: "Example Network",
  description: "A verified protocol with a clear participant reward program.",
  logoPath: `/objects/projects/${projectId}/logo`,
  bannerPath: `/objects/projects/${projectId}/banner`,
  tokenName: "Example Token",
  tokenSymbol: "EXT",
  tokenDetails: "Utility token details for the example network.",
  tokenContractAddress: "0x1234",
  network: "Ethereum",
  smartContractDetails: "Verified contract and audit notes.",
  website: "https://example.test",
} as Project;

test("project listings need every required detail and both uploaded images before review", () => {
  assert.equal(isCompleteProject(completeProject), true);
  assert.equal(isCompleteProject({ ...completeProject, bannerPath: null } as Project), false);
  assert.equal(isCompleteProject({ ...completeProject, website: " " } as Project), false);
});

test("project image paths stay scoped to their own project", () => {
  assert.equal(projectAssetPath(projectId, `/objects/projects/${projectId}/asset-id`), true);
  assert.equal(projectAssetPath(projectId, null), true);
  assert.equal(projectAssetPath(projectId, "/objects/projects/another-project/asset-id"), false);
  assert.equal(projectAssetPath(projectId, `/objects/projects/${projectId}-extra/asset-id`), false);
});

test("project record responses include the public discovery controls required by the API schema", () => {
  const row = {
    ...completeProject,
    companyName: "Example Company",
    category: "Infrastructure",
    projectImages: [],
    documentationUrl: null,
    socialLinks: [],
    additionalInformation: null,
    id: projectId,
    status: "approved",
    isEnabled: true,
    isLocked: false,
    isPubliclyVisible: true,
    isFeatured: false,
    isVerified: true,
    adminLabels: [],
    reviewReason: null,
    version: 1,
    approvedVersion: 1,
    submittedAt: null,
    reviewedAt: null,
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
  } as Project;
  assert.equal(ListMyProjectsResponse.safeParse({ items: [projectRecord(row)] }).success, true);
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
    tasks: [],
    tokenDistributionDetails: "Rewards are delivered after the campaign review.",
    gasPayer: "project_owner",
  };
  assert.equal(CreateProjectCampaignBody.safeParse(campaign).success, false);
  assert.equal(CreateProjectCampaignBody.safeParse({
    ...campaign,
    tasks: [{ type: "other", name: "Follow project", instructions: "Follow the official project account.", rewardAmount: "12.5", required: true }],
    referralRewardDetails: "No referral rewards are offered.",
  }).success, true);
  assert.equal(CreateProjectCampaignBody.safeParse({
    ...campaign,
    tasks: [{ type: "other", name: "Follow project", instructions: "Follow the official project account.", rewardAmount: "-1", required: true }],
    referralRewardDetails: "No referral rewards are offered.",
  }).success, false);
  assert.equal(CreateProjectCampaignBody.safeParse({
    ...campaign,
    tasks: [{ type: "other", name: "Follow project", instructions: "Follow the official project account.", rewardAmount: "1", required: true }],
  }).success, true);
  assert.equal(CreateProjectCampaignBody.safeParse({
    ...campaign,
    referralRewardAmount: undefined,
    tasks: [{ type: "other", name: "Follow project", instructions: "Follow the official project account.", rewardAmount: "1", required: true }],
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
  } finally {
    await db.delete(campaignTaskCompletions).where(eq(campaignTaskCompletions.campaignId, campaignId));
    await db.delete(adminActivity).where(eq(adminActivity.actorUserId, adminId));
    await db.delete(projectCampaigns).where(eq(projectCampaigns.id, campaignId));
    await db.delete(projects).where(eq(projects.id, projectId));
    await db.delete(appUsers).where(eq(appUsers.clerkUserId, adminId));
    await db.delete(appUsers).where(eq(appUsers.clerkUserId, ownerId));
  }
});

test("published projects and campaign review controls stay consistent from Admin to public APIs", async () => {
  const adminId = `visibility_admin_${randomUUID()}`;
  const ownerId = `visibility_owner_${randomUUID()}`;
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
      { clerkUserId: ownerId, role: "project_owner", emailVerifiedAt: new Date() },
    ]);
    await db.insert(projects).values({
      id: projectId,
      ownerUserId: ownerId,
      ...projectSnapshot,
      status: "approved",
      isEnabled: true,
      isPubliclyVisible: true,
      version: 1,
      approvedVersion: 1,
      publishedSnapshot: projectSnapshot,
    });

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

    const disabledProject = await request(app)
      .patch(`/api/admin/project-desk/projects/${projectId}/controls`)
      .set(adminHeader)
      .send({ isEnabled: false })
      .expect(200);
    assert.equal(disabledProject.body.isEnabled, false);
    const hiddenProjectList = await request(app).get("/api/projects").expect(200);
    assert.ok(!hiddenProjectList.body.items.some((item: { id: string }) => item.id === projectId));
    await request(app).get(`/api/projects/${projectId}`).expect(404);
    const reenabledProject = await request(app)
      .patch(`/api/admin/project-desk/projects/${projectId}/controls`)
      .set(adminHeader)
      .send({ isEnabled: true })
      .expect(200);
    assert.equal(reenabledProject.body.isEnabled, true);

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
        tokenDistributionDetails: "The project owner distributes rewards after review.",
        gasPayer: "project_owner",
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

    const submittedCampaign = await request(app)
      .post(`/api/project-desk/campaigns/${campaignId}/submit`)
      .set(ownerHeader)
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

test("uploaded media metadata accepts only bounded PNG, JPEG, and WebP images", () => {
  assert.equal(isValidProjectImageMetadata("image/png", 128), true);
  assert.equal(isValidProjectImageMetadata("image/jpeg; charset=binary", 5 * 1024 * 1024), true);
  assert.equal(isValidProjectImageMetadata("image/webp", 1), true);
  assert.equal(isValidProjectImageMetadata("text/html", 100), false);
  assert.equal(isValidProjectImageMetadata("image/png", 0), false);
  assert.equal(isValidProjectImageMetadata("image/png", 5 * 1024 * 1024 + 1), false);
});
