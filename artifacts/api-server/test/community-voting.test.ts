import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import express, { type Request, type RequestHandler } from "express";
import { eq, inArray } from "drizzle-orm";
import request from "supertest";
import solc from "solc";
import { encodeAbiParameters, encodeEventTopics, encodeFunctionData } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  communityVotingAbi,
  communityVotingCampaignIdFromBytes32,
  communityVotingCampaignIdToBytes32,
  getCommunityVotingRecommendation,
} from "@workspace/community-voting-contract";
import {
  appUsers,
  communityVotingAuditLogs,
  communityVotingAdminWorkItems,
  communityVotingCampaigns,
  communityVotingGasAccounts,
  communityVotingGasTransactions,
  communityVotingSettings,
  communityVotingVotePermits,
  communityVotingVoteSubmissions,
  communityVotingVotes,
  communityVotingWalletLinks,
  db,
  pool,
  projects,
} from "@workspace/db";
import type { PublicClient } from "viem";
import {
  ensureCommunityVotingSettings,
  inspectCommunityVotingTransaction,
  verifyCommunityVotingWalletSignature,
} from "../src/lib/community-voting-chain";
import { ensureCommunityVotingDraft, indexFinalizedCommunityVotingVotes } from "../src/lib/community-voting-data";
import { calculateFinalCommunityVotingResult, getCommunityVotingClosureReason } from "../src/lib/community-voting-finalizer";
import { decimalAmountToBaseUnits } from "../src/lib/community-voting-rewards";
import { calculateRewardVoteLimit } from "../src/lib/campaign-tasks";
import communityVotingRouter from "../src/routes/community-voting";
import { HttpError } from "../src/middlewares/errors";

const routeTestUserId = `community-voting-test-${process.pid}`;
const secondRouteTestUserId = `community-voting-test-second-${process.pid}`;
const adminRouteTestUserId = `community-voting-admin-${process.pid}`;
const ownerRouteTestUserId = `community-voting-owner-${process.pid}`;
const routeTestWallet = privateKeyToAccount(`0x${BigInt(process.pid).toString(16).padStart(64, "0")}`);
const gasAccountTestWallet = privateKeyToAccount(`0x${(BigInt(process.pid) + 2n).toString(16).padStart(64, "0")}`);
const indexerTestUserId = `community-voting-indexer-${process.pid}`;
const indexerTestWallet = privateKeyToAccount(`0x${(BigInt(process.pid) + 1n).toString(16).padStart(64, "0")}`);
const testProjectIds = new Set<string>();

function trackProject(projectId: string) {
  testProjectIds.add(projectId);
  return projectId;
}

async function removeTestProjects(projectIds: string[]) {
  if (!projectIds.length) return;
  const campaigns = await db.select({ id: communityVotingCampaigns.id }).from(communityVotingCampaigns)
    .where(inArray(communityVotingCampaigns.projectId, projectIds));
  const campaignIds = campaigns.map(({ id }) => id);
  if (campaignIds.length) {
    await db.delete(communityVotingAdminWorkItems).where(inArray(communityVotingAdminWorkItems.campaignId, campaignIds));
    await db.delete(communityVotingGasTransactions).where(inArray(communityVotingGasTransactions.campaignId, campaignIds));
    await db.delete(communityVotingGasAccounts).where(inArray(communityVotingGasAccounts.campaignId, campaignIds));
    await db.delete(communityVotingVotes).where(inArray(communityVotingVotes.campaignId, campaignIds));
    await db.delete(communityVotingVoteSubmissions).where(inArray(communityVotingVoteSubmissions.campaignId, campaignIds));
    await db.delete(communityVotingVotePermits).where(inArray(communityVotingVotePermits.campaignId, campaignIds));
    await db.delete(communityVotingAuditLogs).where(inArray(communityVotingAuditLogs.campaignId, campaignIds));
    await db.delete(communityVotingCampaigns).where(inArray(communityVotingCampaigns.id, campaignIds));
  }
  await db.delete(projects).where(inArray(projects.id, projectIds));
}

function authForTests(userId: string): RequestHandler {
  return (req, _res, next) => {
    const auth = Object.assign(
      () => ({ userId, tokenType: "session_token" }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as Request & { auth: unknown }).auth = auth;
    next();
  };
}

after(async () => {
  await removeTestProjects([...testProjectIds]);
  await db.delete(appUsers).where(inArray(appUsers.clerkUserId, [
    routeTestUserId,
    secondRouteTestUserId,
    adminRouteTestUserId,
    ownerRouteTestUserId,
    indexerTestUserId,
  ]));
  await pool.end();
});

function appForUser(userId: string) {
  const app = express();
  app.use(express.json());
  app.use(authForTests(userId));
  app.use(communityVotingRouter);
  app.use((error: unknown, _req: Request, res: express.Response, _next: express.NextFunction) => {
    const httpError = error instanceof HttpError ? error : new HttpError(500, "TEST_ERROR", "Request failed.");
    res.status(httpError.status).json({
      code: httpError.code,
      message: httpError.message,
      diagnostic: error instanceof Error ? error.message : null,
    });
  });
  return app;
}

test("campaign UUIDs round-trip through bytes32 without changing identity", () => {
  const id = "4a95a3a1-c551-41b2-8f75-13e1966b312a";
  const encoded = communityVotingCampaignIdToBytes32(id);
  assert.equal(encoded, "0x4a95a3a1c55141b28f7513e1966b312a00000000000000000000000000000000");
  assert.equal(communityVotingCampaignIdFromBytes32(encoded), id);
  assert.throws(() => communityVotingCampaignIdToBytes32("not-a-uuid"), /UUID/);
  assert.equal(communityVotingCampaignIdFromBytes32(`0x${"a".repeat(64)}`), null);
});

test("final results use a simple majority only after the fixed voting period closes", () => {
  assert.equal(getCommunityVotingRecommendation({ yesVotes: 100, noVotes: 0, isFinalized: false }), "pending");
  assert.equal(getCommunityVotingRecommendation({ yesVotes: 51, noVotes: 49, isFinalized: true }), "approved");
  assert.equal(getCommunityVotingRecommendation({ yesVotes: 50, noVotes: 50, isFinalized: true }), "rejected");
  assert.equal(calculateFinalCommunityVotingResult(2, 1), "approved");
  assert.equal(calculateFinalCommunityVotingResult(1, 1), "rejected");
});

test("campaign closure is detected at the reward cap or only after finalized duration", () => {
  const now = new Date("2027-01-01T03:00:00.000Z");
  const startsAt = new Date("2027-01-01T00:00:00.000Z");
  const endsAt = new Date("2027-01-04T00:00:00.000Z");
  assert.equal(getCommunityVotingClosureReason({
    now,
    finalizedBlockTimestamp: BigInt(now.getTime() / 1_000),
    startsAt,
    endsAt,
    totalVotes: 10,
    maxRewardedVotes: 10,
  }), "reward_pool_exhausted");
  assert.equal(getCommunityVotingClosureReason({
    now: endsAt,
    finalizedBlockTimestamp: BigInt(endsAt.getTime() / 1_000) - 1n,
    startsAt,
    endsAt,
    totalVotes: 0,
    maxRewardedVotes: 10,
  }), null);
  assert.equal(getCommunityVotingClosureReason({
    now: endsAt,
    finalizedBlockTimestamp: BigInt(endsAt.getTime() / 1_000),
    startsAt,
    endsAt,
    totalVotes: 0,
    maxRewardedVotes: 10,
  }), "duration_elapsed");
});

test("owner reward decimals convert exactly and reject excess precision", () => {
  assert.equal(decimalAmountToBaseUnits("12.34005", 6), 12_340_050n);
  assert.equal(decimalAmountToBaseUnits("1", 0), 1n);
  assert.throws(() => decimalAmountToBaseUnits("0.0000001", 6), /at most 6 decimal places/);
  assert.throws(() => decimalAmountToBaseUnits("0", 18), /greater than zero/);
});

test("a vote receipt is accepted only when it includes the exact reward payment", async () => {
  const campaignId = randomUUID();
  const campaignBytes32 = communityVotingCampaignIdToBytes32(campaignId);
  const contractAddress = "0x00000000000000000000000000000000000000a1";
  const rewardTokenAddress = "0x00000000000000000000000000000000000000b2";
  const rewardAmountRaw = "1000000";
  const deadline = 1_800_000_000n;
  const support = true;
  const inputData = encodeFunctionData({
    abi: communityVotingAbi,
    functionName: "castVote",
    args: [campaignBytes32, support, deadline, "0x1234"],
  });
  const voteTopics = encodeEventTopics({
    abi: communityVotingAbi,
    eventName: "VoteCast",
    args: { campaignId: campaignBytes32, voter: routeTestWallet.address },
  });
  const voteData = encodeAbiParameters(
    [{ type: "bool" }, { type: "uint64" }],
    [support, 1_800_000_000n],
  );
  const rewardTopics = encodeEventTopics({
    abi: communityVotingAbi,
    eventName: "VoteRewardPaid",
    args: { campaignId: campaignBytes32, voter: routeTestWallet.address, rewardToken: rewardTokenAddress },
  });
  const receipt = (paidAmount: bigint) => ({
    status: "success",
    gasUsed: 50_000n,
    effectiveGasPrice: 3_000_000_000n,
    blockNumber: 100n,
    blockHash: `0x${"ab".repeat(32)}`,
    logs: [
      { address: contractAddress, topics: voteTopics, data: voteData, logIndex: 0 },
      {
        address: contractAddress,
        topics: rewardTopics,
        data: encodeAbiParameters([{ type: "uint256" }], [paidAmount]),
        logIndex: 1,
      },
    ],
  });
  const makeClient = (paidAmount: bigint) => ({
    getTransaction: async () => ({
      chainId: 97,
      to: contractAddress,
      from: routeTestWallet.address,
      input: inputData,
    }),
    getTransactionReceipt: async () => receipt(paidAmount),
    getBlock: async ({ blockTag }: { blockTag?: string }) => blockTag === "finalized"
      ? { number: 100n }
      : { hash: `0x${"ab".repeat(32)}` },
  } as unknown as PublicClient);

  const verified = await inspectCommunityVotingTransaction({
    transactionHash: `0x${"cd".repeat(32)}`,
    campaignId,
    walletAddress: routeTestWallet.address,
    contractAddress,
    rewardTokenAddress,
    rewardAmountRaw,
    client: makeClient(BigInt(rewardAmountRaw)),
  });
  assert.equal(verified.state, "confirmed");
  assert.equal(verified.rewardAmountRaw, rewardAmountRaw);
  assert.equal(verified.gasPayerAddress, routeTestWallet.address);
  assert.equal(verified.nativeAmountWei, "150000000000000");

  const unpaid = await inspectCommunityVotingTransaction({
    transactionHash: `0x${"ef".repeat(32)}`,
    campaignId,
    walletAddress: routeTestWallet.address,
    contractAddress,
    rewardTokenAddress,
    rewardAmountRaw,
    client: makeClient(BigInt(rewardAmountRaw) - 1n),
  });
  assert.equal(unpaid.state, "failed");
  assert.match(unpaid.reason ?? "", /exact token-reward events/);
});

test("wallet challenge signatures verify against the linked wallet address", async () => {
  const account = privateKeyToAccount(`0x${"0".repeat(63)}1`);
  const message = "Airdrop Launchpad wallet challenge for test";
  const signature = await account.signMessage({ message });
  assert.equal(await verifyCommunityVotingWalletSignature({
    address: account.address,
    message,
    signature,
  }), true);
  assert.equal(await verifyCommunityVotingWalletSignature({
    address: "0x0000000000000000000000000000000000000002",
    message,
    signature,
  }), false);
  assert.equal(await verifyCommunityVotingWalletSignature({
    address: account.address,
    message: `${message} changed`,
    signature,
  }), false);
});

test("Solidity voting contract compiles and exposes the same voting events and entry points", async () => {
  const source = await readFile(new URL("../../../contracts/CommunityVoting.sol", import.meta.url), "utf8");
  const output = JSON.parse(solc.compile(JSON.stringify({
    language: "Solidity",
    sources: { "CommunityVoting.sol": { content: source } },
     settings: {
       optimizer: { enabled: true, runs: 200 },
       viaIR: true,
       outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
     },
  }))) as {
    errors?: Array<{ severity: string; formattedMessage: string }>;
    contracts?: Record<string, Record<string, { abi: Array<{ type: string; name?: string }>; evm: { bytecode: { object: string } } }>>;
  };
  const failures = output.errors?.filter((error) => error.severity === "error") ?? [];
  assert.deepEqual(failures.map((error) => error.formattedMessage), []);
  const compiled = output.contracts?.["CommunityVoting.sol"]?.CommunityVoting;
  assert.ok(compiled?.evm.bytecode.object);
  const contractFunctions = new Set(compiled.abi.filter((entry) => entry.type === "function").map((entry) => entry.name));
  const exportedFunctions = new Set(communityVotingAbi.filter((entry) => entry.type === "function").map((entry) => entry.name));
  for (const functionName of ["activateCampaign", "castVote", "closeCampaign", "closeIfUnderfunded", "withdrawUnusedReward", "getCampaign", "hasVoted", "voteAuthorizer", "paused", "contractVersion"]) {
    assert.ok(contractFunctions.has(functionName), `compiled contract is missing ${functionName}`);
    assert.ok(exportedFunctions.has(functionName), `shared ABI is missing ${functionName}`);
  }
  const contractEvents = new Set(compiled.abi.filter((entry) => entry.type === "event").map((entry) => entry.name));
  assert.ok(contractEvents.has("CampaignConfigured"));
  assert.ok(contractEvents.has("RewardPoolFunded"));
  assert.ok(contractEvents.has("VoteCast"));
  assert.ok(contractEvents.has("VoteRewardPaid"));
  assert.ok(contractEvents.has("CampaignClosed"));
  assert.ok(contractEvents.has("RewardRemainderReturned"));
  assert.match(source, /contractVersion\s*=\s*3/);
});

test("Admin voting settings remain protected and public ballots do not open when disabled", async () => {
  await db.insert(appUsers).values([
    { clerkUserId: routeTestUserId, role: "user", status: "active" },
    { clerkUserId: adminRouteTestUserId, role: "admin", status: "active" },
  ]).onConflictDoNothing();
  const app = appForUser(routeTestUserId);

  await request(app).get("/admin/community-voting/settings").expect(403);
  const publicResponse = await request(app).get("/community-voting/campaigns").expect(200);
  assert.ok(Array.isArray(publicResponse.body.items));
  const originalSettings = await ensureCommunityVotingSettings();
  const adminApp = appForUser(adminRouteTestUserId);
  try {
    const adminSettings = await request(adminApp).get("/admin/community-voting/settings").expect(200);
    assert.equal(typeof adminSettings.body.contractVersionVerified, "boolean");
    const settingsInput = {
      contractAddress: originalSettings.contractAddress,
      authorizerAddress: originalSettings.authorizerAddress,
      firstBlock: originalSettings.firstBlock,
      isEnabled: false,
    };
    const changedSettings = await request(adminApp)
      .put("/admin/community-voting/settings")
      .send(settingsInput);
    assert.equal(changedSettings.status, 200, JSON.stringify(changedSettings.body));
  } finally {
    await db.update(communityVotingSettings)
      .set({
        contractAddress: originalSettings.contractAddress,
        authorizerAddress: originalSettings.authorizerAddress,
        firstBlock: originalSettings.firstBlock,
        lastIndexedBlock: originalSettings.lastIndexedBlock,
        isEnabled: originalSettings.isEnabled,
      })
      .where(eq(communityVotingSettings.id, "primary"));
  }
});

test("wallet verification links the signing address to one account and rejects replay or cross-account reuse", async () => {
  await db.insert(appUsers).values([
    { clerkUserId: routeTestUserId, role: "user", status: "active" },
    { clerkUserId: secondRouteTestUserId, role: "user", status: "active" },
  ]).onConflictDoNothing();
  const firstApp = appForUser(routeTestUserId);
  const challenge = await request(firstApp)
    .post("/community-voting/wallet-challenges")
    .send({ walletAddress: routeTestWallet.address })
    .expect(201);
  const signature = await routeTestWallet.signMessage({ message: challenge.body.message });
  const linked = await request(firstApp)
    .post("/community-voting/wallet-links")
    .send({ challengeId: challenge.body.challengeId, signature })
    .expect(200);
  assert.equal(linked.body.walletAddress.toLowerCase(), routeTestWallet.address.toLowerCase());

  await request(firstApp)
    .post("/community-voting/wallet-links")
    .send({ challengeId: challenge.body.challengeId, signature })
    .expect(409);
  const history = await request(firstApp).get("/community-voting/me/history").expect(200);
  assert.equal(history.body.wallet.walletAddress.toLowerCase(), routeTestWallet.address.toLowerCase());
  assert.deepEqual(history.body.items, []);

  const secondChallenge = await request(appForUser(secondRouteTestUserId))
    .post("/community-voting/wallet-challenges")
    .send({ walletAddress: routeTestWallet.address })
    .expect(201);
  const secondSignature = await routeTestWallet.signMessage({ message: secondChallenge.body.message });
  await request(appForUser(secondRouteTestUserId))
    .post("/community-voting/wallet-links")
    .send({ challengeId: secondChallenge.body.challengeId, signature: secondSignature })
    .expect(409);
});

test("Owner-set E-Voting allocation stays separate and uses exact token arithmetic", async () => {
  await db.insert(appUsers).values({ clerkUserId: ownerRouteTestUserId, role: "project_owner", status: "active" }).onConflictDoNothing();
  const [project] = await db.insert(projects).values({
    ownerUserId: ownerRouteTestUserId,
    name: `Voting allocation ${process.pid}`,
    description: "Owner reward allocation test.",
    tokenName: "Test Token",
    tokenSymbol: "TST",
    tokenDetails: "Test token details for E-Voting allocation.",
    network: "BNB Smart Chain",
    smartContractDetails: "Test-only allocation fixture.",
    website: "https://example.com",
  }).returning();
  trackProject(project.id);
  const draft = await ensureCommunityVotingDraft(project.id, ownerRouteTestUserId);
  assert.equal(draft.rewardAllocation, "0");
  assert.equal(draft.rewardPerVote, "0");
  assert.equal(draft.maxRewardedVotes, null);
  assert.equal(calculateRewardVoteLimit("12", "0.3"), 40);
  assert.throws(() => calculateRewardVoteLimit("0.2", "0.3"), /cover at least one positive/);
  assert.throws(() => calculateRewardVoteLimit("1", "0"), /cover at least one positive/);

  const saved = await request(appForUser(ownerRouteTestUserId))
    .put(`/project-desk/projects/${project.id}/community-voting`)
    .send({ rewardAllocation: "12", rewardPerVote: "0.3" })
    .expect(200);
  assert.equal(saved.body.campaign.rewardAllocation, "12");
  assert.equal(saved.body.campaign.rewardPerVote, "0.3");
  assert.equal(saved.body.campaign.maxRewardedVotes, 40);
});

test("owner gas wallet requires a signed project-specific challenge and never links the wallet as a voter", async () => {
  await db.insert(appUsers).values({ clerkUserId: ownerRouteTestUserId, role: "project_owner", status: "active" }).onConflictDoNothing();
  const [project] = await db.insert(projects).values({
    ownerUserId: ownerRouteTestUserId,
    name: `Voting gas wallet ${process.pid}`,
    description: "Isolated gas-wallet registration test.",
    tokenName: "Test Token",
    tokenSymbol: "TST",
    tokenDetails: "Test token details.",
    network: "BNB Smart Chain",
    smartContractDetails: "Test-only gas account fixture.",
    website: "https://example.com",
  }).returning();
  const projectId = trackProject(project.id);
  const ownerApp = appForUser(ownerRouteTestUserId);
  const challenge = await request(ownerApp)
    .post("/community-voting/wallet-challenges")
    .send({ walletAddress: gasAccountTestWallet.address, purpose: "gas_account", projectId })
    .expect(201);
  const signature = await gasAccountTestWallet.signMessage({ message: challenge.body.message });
  await request(ownerApp)
    .post("/community-voting/wallet-links")
    .send({ challengeId: challenge.body.challengeId, signature })
    .expect(200);

  const [campaign] = await db.select().from(communityVotingCampaigns)
    .where(eq(communityVotingCampaigns.projectId, projectId))
    .limit(1);
  const [gasAccount] = await db.select().from(communityVotingGasAccounts)
    .where(eq(communityVotingGasAccounts.campaignId, campaign.id))
    .limit(1);
  const [voterLink] = await db.select().from(communityVotingWalletLinks)
    .where(eq(communityVotingWalletLinks.clerkUserId, ownerRouteTestUserId))
    .limit(1);
  assert.equal(gasAccount.walletIdentity, gasAccountTestWallet.address.toLowerCase());
  assert.equal(voterLink, undefined);
  const ownerCampaign = await request(ownerApp)
    .get(`/project-desk/projects/${projectId}/community-voting`)
    .expect(200);
  assert.equal(ownerCampaign.body.campaign.gasAccount.walletAddress, gasAccountTestWallet.address);
  assert.equal(ownerCampaign.body.campaign.gasAccount.balanceWei, null);
});

test("owner cannot submit an E-Voting campaign before a verified gas wallet exists", async () => {
  await db.insert(appUsers).values({ clerkUserId: ownerRouteTestUserId, role: "project_owner", status: "active" }).onConflictDoNothing();
  const [project] = await db.insert(projects).values({
    ownerUserId: ownerRouteTestUserId,
    name: `Voting submission gate ${process.pid}`,
    description: "Isolated owner submission prerequisite test.",
    tokenName: "Test Token",
    tokenSymbol: "TST",
    tokenDetails: "Test token details.",
    network: "BNB Smart Chain",
    smartContractDetails: "Test-only submission fixture.",
    website: "https://example.com",
    status: "approved",
  }).returning();
  const projectId = trackProject(project.id);
  const campaign = await ensureCommunityVotingDraft(project.id, ownerRouteTestUserId);
  await db.update(communityVotingCampaigns)
    .set({ rewardAllocation: "100", rewardPerVote: "1", maxRewardedVotes: 100 })
    .where(eq(communityVotingCampaigns.id, campaign.id));
  await request(appForUser(ownerRouteTestUserId))
    .post(`/project-desk/projects/${projectId}/community-voting/submit`)
    .expect(409)
    .expect(({ body }) => assert.equal(body.code, "COMMUNITY_VOTING_GAS_WALLET_REQUIRED"));
  const [afterSubmit] = await db.select().from(communityVotingCampaigns)
    .where(eq(communityVotingCampaigns.id, campaign.id))
    .limit(1);
  assert.equal(afterSubmit.status, "draft");
  assert.equal(afterSubmit.submittedAt, null);
});

test("Admin review decisions require a reason and appear in the protected campaign report", async () => {
  await db.insert(appUsers).values([
    { clerkUserId: routeTestUserId, role: "user", status: "active" },
    { clerkUserId: adminRouteTestUserId, role: "admin", status: "active" },
  ]).onConflictDoNothing();
  const originalSettings = await ensureCommunityVotingSettings();
  let projectId: string | null = null;
  try {
    await db.update(communityVotingSettings)
      .set({ isEnabled: false })
      .where(eq(communityVotingSettings.id, "primary"));
    const [project] = await db.insert(projects).values({
      ownerUserId: routeTestUserId,
      name: `Voting review ${process.pid}`,
      description: "Admin review audit test project.",
      tokenName: "Review Token",
      tokenSymbol: "RVT",
      tokenDetails: "Test token details for Admin review.",
      network: "BNB Smart Chain",
      smartContractDetails: "Test-only Admin review fixture.",
      website: "https://example.com",
    }).returning();
    projectId = trackProject(project.id);
    const [campaign] = await db.insert(communityVotingCampaigns).values({
      id: randomUUID(),
      projectId: project.id,
      ownerUserId: routeTestUserId,
      status: "review_pending",
      rewardAllocation: "50",
      rewardPerVote: "1",
      maxRewardedVotes: 50,
      submittedAt: new Date(),
    }).returning();

    await request(appForUser(routeTestUserId))
      .get("/admin/community-voting/campaigns")
      .expect(403);
    await request(appForUser(adminRouteTestUserId))
      .post(`/admin/community-voting/campaigns/${campaign.id}/review`)
      .send({ decision: "request_changes", reason: "No" })
      .expect(400);
    await request(appForUser(adminRouteTestUserId))
      .post(`/admin/community-voting/campaigns/${campaign.id}/review`)
      .send({ decision: "request_changes", reason: "Please clarify the schedule." })
      .expect(200);

    const [reviewed] = await db.select().from(communityVotingCampaigns)
      .where(eq(communityVotingCampaigns.id, campaign.id))
      .limit(1);
    assert.equal(reviewed.status, "changes_requested");
    assert.equal(reviewed.reviewReason, "Please clarify the schedule.");
    assert.equal(reviewed.reviewedBy, adminRouteTestUserId);
    assert.ok(reviewed.reviewedAt instanceof Date);
    const [audit] = await db.select().from(communityVotingAuditLogs)
      .where(eq(communityVotingAuditLogs.campaignId, campaign.id))
      .limit(1);
    assert.equal(audit.actorUserId, adminRouteTestUserId);
    assert.equal(audit.reason, "Please clarify the schedule.");

    const report = await request(appForUser(adminRouteTestUserId))
      .get("/admin/community-voting/campaigns")
      .expect(200);
    const reportItem = report.body.items.find((item: { id: string }) => item.id === campaign.id);
    assert.ok(reportItem);
    assert.equal(reportItem.status, "changes_requested");
    assert.equal(reportItem.totalVotes, 0);
    assert.equal(reportItem.recommendation, "pending");

    await db.update(communityVotingCampaigns)
      .set({ status: "approved" })
      .where(eq(communityVotingCampaigns.id, campaign.id));
    const blockedActivation = await request(appForUser(adminRouteTestUserId))
      .post(`/admin/community-voting/campaigns/${campaign.id}/activate`)
      .send({ transactionHash: `0x${"55".repeat(32)}` })
      .expect(409);
    assert.equal(blockedActivation.body.code, "COMMUNITY_VOTING_GAS_WALLET_REQUIRED");
  } finally {
    if (projectId) await removeTestProjects([projectId]);
    await db.update(communityVotingSettings)
      .set({ isEnabled: originalSettings.isEnabled })
      .where(eq(communityVotingSettings.id, "primary"));
  }
});

test("Admin closure follow-up is recorded, resolved with a note, and cannot be resolved twice", async () => {
  await db.insert(appUsers).values([
    { clerkUserId: routeTestUserId, role: "user", status: "active" },
    { clerkUserId: adminRouteTestUserId, role: "admin", status: "active" },
  ]).onConflictDoNothing();
  const [project] = await db.insert(projects).values({
    ownerUserId: routeTestUserId,
    name: `Voting closure work ${process.pid}`,
    description: "Isolated closure work test.",
    tokenName: "Test Token",
    tokenSymbol: "TST",
    tokenDetails: "Test token details.",
    network: "BNB Smart Chain",
    smartContractDetails: "Test-only closure fixture.",
    website: "https://example.com",
  }).returning();
  trackProject(project.id);
  const now = new Date();
  const [campaign] = await db.insert(communityVotingCampaigns).values({
    projectId: project.id,
    ownerUserId: routeTestUserId,
    status: "approved",
    startsAt: new Date(now.getTime() - 73 * 60 * 60 * 1_000),
    endsAt: new Date(now.getTime() - 60 * 60 * 1_000),
    finalizedAt: now,
    finalResult: "approved",
    closureReason: "duration_elapsed",
  }).returning();
  await db.insert(communityVotingAdminWorkItems).values({
    campaignId: campaign.id,
    projectId: project.id,
    closedAt: now,
  });
  const admin = appForUser(adminRouteTestUserId);
  const resolved = await request(admin)
    .patch(`/admin/community-voting/campaigns/${campaign.id}/work-item`)
    .send({ resolutionNote: "Reviewed the final result and owner notification." })
    .expect(200);
  assert.equal(resolved.body.closureWork.status, "resolved");
  assert.equal(resolved.body.closureWork.resolutionNote, "Reviewed the final result and owner notification.");
  await request(admin)
    .patch(`/admin/community-voting/campaigns/${campaign.id}/work-item`)
    .send({ resolutionNote: "Repeat" })
    .expect(409);
});

test("vote synchronization counts only linked, authorized events at or below the finalized block", async () => {
  await db.insert(appUsers).values([
    { clerkUserId: indexerTestUserId, role: "user", status: "active" },
    { clerkUserId: routeTestUserId, role: "user", status: "active" },
    { clerkUserId: adminRouteTestUserId, role: "admin", status: "active" },
  ]).onConflictDoNothing();
  const originalSettings = await ensureCommunityVotingSettings();
  let projectId: string | null = null;
  let uniquenessProjectId: string | null = null;
  const nowSeconds = Math.floor(Date.now() / 1_000);
  const campaignId = "6e5d2c01-82c8-4a9c-a42a-3c6ca82e5f11";
  const contractAddress = `0x${"11".repeat(20)}`;
  const finalizedTransactionHash = `0x${"22".repeat(32)}`;
  const unfinalizedTransactionHash = `0x${"33".repeat(32)}`;
  const eventBlockHash = `0x${"44".repeat(32)}`;
  const campaignBytes32 = communityVotingCampaignIdToBytes32(campaignId);

  try {
    const [project] = await db.insert(projects).values({
      ownerUserId: routeTestUserId,
      name: `Voting indexer ${process.pid}`,
      description: "Finalized event synchronization test.",
      tokenName: "Test Token",
      tokenSymbol: "TST",
      tokenDetails: "Test token details for the event-indexer test.",
      network: "BNB Smart Chain",
      smartContractDetails: "Test-only event-indexer fixture.",
      website: "https://example.com",
    }).returning();
    projectId = trackProject(project.id);
    await db.insert(communityVotingCampaigns).values({
      id: campaignId,
      projectId: project.id,
      ownerUserId: routeTestUserId,
      status: "approved",
      startsAt: new Date((nowSeconds - 60) * 1_000),
      endsAt: new Date((nowSeconds + 3_600) * 1_000),
      rewardAllocation: "100",
      rewardPerVote: "1",
      rewardTokenAddress: "0x0000000000000000000000000000000000000001",
      rewardFundingWallet: indexerTestWallet.address,
      rewardTokenDecimals: 18,
      rewardAllocationRaw: "100000000000000000000",
      rewardPerVoteRaw: "1000000000000000000",
      maxRewardedVotes: 100,
    });
    await db.insert(communityVotingWalletLinks).values({
      clerkUserId: indexerTestUserId,
      walletAddress: indexerTestWallet.address,
      walletIdentity: indexerTestWallet.address.toLowerCase(),
    });
    await db.insert(communityVotingVotePermits).values({
      campaignId,
      clerkUserId: indexerTestUserId,
      walletIdentity: indexerTestWallet.address.toLowerCase(),
      choice: "yes",
      deadline: new Date((nowSeconds + 600) * 1_000),
    });
    await db.insert(communityVotingVoteSubmissions).values({
      campaignId,
      clerkUserId: indexerTestUserId,
      walletAddress: indexerTestWallet.address,
      walletIdentity: indexerTestWallet.address.toLowerCase(),
      choice: "yes",
      transactionHash: finalizedTransactionHash,
      status: "pending",
    });
    await db.update(communityVotingSettings)
      .set({
        contractAddress,
        firstBlock: 10,
        lastIndexedBlock: 9,
        isEnabled: true,
      })
      .where(eq(communityVotingSettings.id, "primary"));
    await db.delete(appUsers).where(eq(appUsers.clerkUserId, indexerTestUserId));

    const finalizedLog = {
      blockNumber: 100n,
      blockHash: eventBlockHash,
      transactionHash: finalizedTransactionHash,
      logIndex: 0,
      args: {
        campaignId: campaignBytes32,
        voter: indexerTestWallet.address,
        support: true,
        timestamp: BigInt(nowSeconds),
      },
    };
    const unfinalizedLog = {
      ...finalizedLog,
      blockNumber: 101n,
      transactionHash: unfinalizedTransactionHash,
      logIndex: 1,
    };
    const finalizedRewardLog = {
      ...finalizedLog,
      logIndex: 1,
      args: {
        campaignId: campaignBytes32,
        voter: indexerTestWallet.address,
        rewardToken: "0x0000000000000000000000000000000000000001",
        amount: 1_000_000_000_000_000_000n,
      },
    };
    const unfinalizedRewardLog = { ...finalizedRewardLog, blockNumber: 101n, transactionHash: unfinalizedTransactionHash, logIndex: 2 };
    let eventReads = 0;
    const client = {
      getBlock: async () => ({ number: 100n }),
      getContractEvents: async ({ eventName }: { eventName: string }) => {
        eventReads += 1;
        return eventName === "VoteCast"
          ? [finalizedLog, unfinalizedLog]
          : [finalizedRewardLog, unfinalizedRewardLog];
      },
    } as unknown as Pick<PublicClient, "getBlock" | "getContractEvents">;
    const readiness = {
      chainId: 97 as const,
      networkName: "BNB Smart Chain Testnet",
      contractAddress,
      authorizerAddress: indexerTestWallet.address,
      firstBlock: 10,
      lastIndexedBlock: 9,
      rpcConfigured: true,
      signerKeyConfigured: true,
      chainVerified: true,
      contractCodeVerified: true,
      contractVersion: 3,
      contractVersionVerified: true,
      signerMatches: true,
      contractPaused: false,
      deploymentBlockVerified: true,
      isEnabled: true,
      ready: true,
      blockReason: null,
    };
    await indexFinalizedCommunityVotingVotes(db, { client, readiness });
    const votes = await db.select().from(communityVotingVotes)
      .where(eq(communityVotingVotes.campaignId, campaignId));
    const [submission] = await db.select().from(communityVotingVoteSubmissions)
      .where(eq(communityVotingVoteSubmissions.transactionHash, finalizedTransactionHash));
    assert.equal(votes.length, 1);
    assert.equal(votes[0].transactionHash, finalizedTransactionHash);
    assert.equal(votes[0].clerkUserId, null);
    assert.equal(votes[0].rewardAmountRaw, "1000000000000000000");
    assert.equal(votes[0].rewardTokenAddress, "0x0000000000000000000000000000000000000001");
    assert.equal(submission.status, "confirmed");
    assert.equal(submission.clerkUserId, null);
    assert.equal(eventReads, 2);

    await indexFinalizedCommunityVotingVotes(db, {
      client: { ...client, getContractEvents: async () => { eventReads += 1; return [finalizedLog]; } },
      readiness: { ...readiness, lastIndexedBlock: 100 },
    });
    const afterRetry = await db.select().from(communityVotingVotes)
      .where(eq(communityVotingVotes.campaignId, campaignId));
    assert.equal(afterRetry.length, 1);
    assert.equal(eventReads, 2);

    await db.update(communityVotingSettings)
      .set({ isEnabled: false })
      .where(eq(communityVotingSettings.id, "primary"));
    const report = await request(appForUser(adminRouteTestUserId))
      .get("/admin/community-voting/campaigns")
      .expect(200);
    const reportItem = report.body.items.find((item: { id: string }) => item.id === campaignId);
    assert.ok(reportItem);
    assert.equal(reportItem.yesVotes, 1);
    assert.equal(reportItem.noVotes, 0);
    assert.equal(reportItem.totalVotes, 1);

    const [uniquenessProject] = await db.insert(projects).values({
      ownerUserId: routeTestUserId,
      name: `Voting uniqueness ${process.pid}`,
      description: "Duplicate vote constraint test project.",
      tokenName: "Unique Token",
      tokenSymbol: "UNT",
      tokenDetails: "Test token details for duplicate vote constraints.",
      network: "BNB Smart Chain",
      smartContractDetails: "Test-only uniqueness fixture.",
      website: "https://example.com",
    }).returning();
    uniquenessProjectId = trackProject(uniquenessProject.id);
    const uniquenessCampaignId = randomUUID();
    await db.insert(communityVotingCampaigns).values({
      id: uniquenessCampaignId,
      projectId: uniquenessProject.id,
      ownerUserId: routeTestUserId,
      status: "approved",
      rewardAllocation: "100",
      rewardPerVote: "1",
      maxRewardedVotes: 100,
    });
    const firstVote = {
      campaignId: uniquenessCampaignId,
      clerkUserId: routeTestUserId,
      walletAddress: routeTestWallet.address,
      walletIdentity: routeTestWallet.address.toLowerCase(),
      choice: "yes",
      transactionHash: `0x${"55".repeat(32)}`,
      logIndex: 0,
      blockNumber: 200,
      blockHash: `0x${"66".repeat(32)}`,
    };
    await db.insert(communityVotingVotes).values(firstVote);
    await assert.rejects(
      db.insert(communityVotingVotes).values({
        ...firstVote,
        walletAddress: indexerTestWallet.address,
        walletIdentity: indexerTestWallet.address.toLowerCase(),
        transactionHash: `0x${"77".repeat(32)}`,
        logIndex: 1,
      }),
      (error: unknown) => (error as { cause?: { code?: string } }).cause?.code === "23505",
    );
    await assert.rejects(
      db.insert(communityVotingVotes).values({
        ...firstVote,
        clerkUserId: adminRouteTestUserId,
        transactionHash: `0x${"88".repeat(32)}`,
        logIndex: 2,
      }),
      (error: unknown) => (error as { cause?: { code?: string } }).cause?.code === "23505",
    );
  } finally {
    await removeTestProjects([projectId, uniquenessProjectId].filter((id): id is string => Boolean(id)));
    await db.update(communityVotingSettings)
      .set({
        contractAddress: originalSettings.contractAddress,
        authorizerAddress: originalSettings.authorizerAddress,
        firstBlock: originalSettings.firstBlock,
        lastIndexedBlock: originalSettings.lastIndexedBlock,
        isEnabled: originalSettings.isEnabled,
      })
      .where(eq(communityVotingSettings.id, "primary"));
  }
});
