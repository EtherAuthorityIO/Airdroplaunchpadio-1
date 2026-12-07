import { test } from "node:test";
import assert from "node:assert/strict";
import type { Project, ProjectCampaign } from "@workspace/db";
import {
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
