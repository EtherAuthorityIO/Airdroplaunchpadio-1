import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import express, { type Request, type RequestHandler } from "express";
import { eq, inArray } from "drizzle-orm";
import request from "supertest";
import solc from "solc";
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
  communityVotingCampaigns,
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
import { ensureCommunityVotingSettings, verifyCommunityVotingWalletSignature } from "../src/lib/community-voting-chain";
import { ensureCommunityVotingDraft, indexFinalizedCommunityVotingVotes } from "../src/lib/community-voting-data";
import communityVotingRouter from "../src/routes/community-voting";
import { HttpError } from "../src/middlewares/errors";

const routeTestUserId = `community-voting-test-${process.pid}`;
const secondRouteTestUserId = `community-voting-test-second-${process.pid}`;
const adminRouteTestUserId = `community-voting-admin-${process.pid}`;
const routeTestWallet = privateKeyToAccount(`0x${BigInt(process.pid).toString(16).padStart(64, "0")}`);
const indexerTestUserId = `community-voting-indexer-${process.pid}`;
const indexerTestWallet = privateKeyToAccount(`0x${(BigInt(process.pid) + 1n).toString(16).padStart(64, "0")}`);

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
  await db.delete(appUsers).where(inArray(appUsers.clerkUserId, [
    routeTestUserId,
    secondRouteTestUserId,
    adminRouteTestUserId,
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

test("recommendation requires the Admin minimum, target and a strict yes majority", () => {
  const rules = { minimumParticipation: 100, positiveVoteTarget: 10_000 };
  assert.equal(getCommunityVotingRecommendation({ ...rules, yesVotes: 99, noVotes: 0 }), "minimum_not_met");
  assert.equal(getCommunityVotingRecommendation({ ...rules, yesVotes: 10_000, noVotes: 0 }), "admin_review_recommended");
  assert.equal(getCommunityVotingRecommendation({ ...rules, yesVotes: 10_000, noVotes: 10_000 }), "negative_majority");
  assert.equal(getCommunityVotingRecommendation({ ...rules, yesVotes: 9_999, noVotes: 1 }), "target_not_met");
  assert.equal(getCommunityVotingRecommendation({
    minimumParticipation: null,
    positiveVoteTarget: 10_000,
    yesVotes: 10_000,
    noVotes: 0,
  }), "not_ready");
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
    settings: { outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } },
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
  for (const functionName of ["configureCampaign", "castVote", "getCampaign", "hasVoted", "voteAuthorizer", "paused"]) {
    assert.ok(contractFunctions.has(functionName), `compiled contract is missing ${functionName}`);
    assert.ok(exportedFunctions.has(functionName), `shared ABI is missing ${functionName}`);
  }
  const contractEvents = new Set(compiled.abi.filter((entry) => entry.type === "event").map((entry) => entry.name));
  assert.ok(contractEvents.has("CampaignConfigured"));
  assert.ok(contractEvents.has("VoteCast"));
});

test("Admin voting routes require Admin and public campaigns remain hidden while integration is disabled", async () => {
  await db.insert(appUsers).values([
    { clerkUserId: routeTestUserId, role: "user", status: "active" },
    { clerkUserId: adminRouteTestUserId, role: "admin", status: "active" },
  ]).onConflictDoNothing();
  const app = appForUser(routeTestUserId);

  await request(app).get("/admin/community-voting/settings").expect(403);
  const publicResponse = await request(app).get("/community-voting/campaigns").expect(200);
  assert.deepEqual(publicResponse.body, { items: [] });
  const originalSettings = await ensureCommunityVotingSettings();
  const adminApp = appForUser(adminRouteTestUserId);
  try {
    const adminSettings = await request(adminApp).get("/admin/community-voting/settings").expect(200);
    assert.equal(adminSettings.body.requireRewardCampaignForNewListings, true);
    const settingsInput = {
      contractAddress: originalSettings.contractAddress,
      authorizerAddress: originalSettings.authorizerAddress,
      firstBlock: originalSettings.firstBlock,
      isEnabled: false,
      requireRewardCampaignForNewListings: false,
    };
    const changedSettings = await request(adminApp)
      .put("/admin/community-voting/settings")
      .send(settingsInput);
    assert.equal(changedSettings.status, 200, JSON.stringify(changedSettings.body));
    assert.equal(changedSettings.body.requireRewardCampaignForNewListings, false);
    const restoredSettings = await request(adminApp)
      .put("/admin/community-voting/settings")
      .send({ ...settingsInput, requireRewardCampaignForNewListings: true });
    assert.equal(restoredSettings.status, 200, JSON.stringify(restoredSettings.body));
    assert.equal(restoredSettings.body.requireRewardCampaignForNewListings, true);
  } finally {
    await db.update(communityVotingSettings)
      .set({
        contractAddress: originalSettings.contractAddress,
        authorizerAddress: originalSettings.authorizerAddress,
        firstBlock: originalSettings.firstBlock,
        lastIndexedBlock: originalSettings.lastIndexedBlock,
        isEnabled: originalSettings.isEnabled,
        requireRewardCampaignForNewListings: originalSettings.requireRewardCampaignForNewListings,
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

test("Admin reward policy applies to new voting drafts without changing existing listings", async () => {
  await db.insert(appUsers).values({ clerkUserId: routeTestUserId, role: "user", status: "active" }).onConflictDoNothing();
  const originalSettings = await ensureCommunityVotingSettings();
  const projectIds: string[] = [];
  try {
    await db.update(communityVotingSettings)
      .set({ requireRewardCampaignForNewListings: false })
      .where(eq(communityVotingSettings.id, "primary"));
    const projectValues = (name: string) => ({
      ownerUserId: routeTestUserId,
      name,
      description: "E-Voting policy test project.",
      tokenName: "Test Token",
      tokenSymbol: "TST",
      tokenDetails: "Test token details for the E-Voting policy test.",
      network: "BNB Smart Chain",
      smartContractDetails: "Test-only policy fixture.",
      website: "https://example.com",
    });
    const [optionalProject] = await db.insert(projects).values(projectValues(`Voting optional ${process.pid}`)).returning();
    projectIds.push(optionalProject.id);
    const optionalDraft = await ensureCommunityVotingDraft(optionalProject.id, routeTestUserId);
    assert.equal(optionalDraft.rewardConfigurationRequired, false);

    await db.update(communityVotingSettings)
      .set({ requireRewardCampaignForNewListings: true })
      .where(eq(communityVotingSettings.id, "primary"));
    const [requiredProject] = await db.insert(projects).values(projectValues(`Voting required ${process.pid}`)).returning();
    projectIds.push(requiredProject.id);
    const requiredDraft = await ensureCommunityVotingDraft(requiredProject.id, routeTestUserId);
    assert.equal(requiredDraft.rewardConfigurationRequired, true);
    const [unchangedDraft] = await db.select().from(communityVotingSettings)
      .where(eq(communityVotingSettings.id, "primary"))
      .limit(1);
    assert.equal(unchangedDraft.requireRewardCampaignForNewListings, true);
    const [storedOptionalDraft] = await db.select().from(communityVotingCampaigns)
      .where(eq(communityVotingCampaigns.projectId, optionalProject.id))
      .limit(1);
    assert.equal(storedOptionalDraft.rewardConfigurationRequired, false);
  } finally {
    if (projectIds.length) await db.delete(projects).where(inArray(projects.id, projectIds));
    await db.update(communityVotingSettings)
      .set({ requireRewardCampaignForNewListings: originalSettings.requireRewardCampaignForNewListings })
      .where(eq(communityVotingSettings.id, "primary"));
  }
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
    projectId = project.id;
    const [campaign] = await db.insert(communityVotingCampaigns).values({
      id: randomUUID(),
      projectId: project.id,
      ownerUserId: routeTestUserId,
      rewardConfigurationRequired: false,
      status: "review_pending",
      startsAt: new Date(Date.now() + 60_000),
      endsAt: new Date(Date.now() + 3_600_000),
      minimumParticipation: 5,
      positiveVoteTarget: 10_000,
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
    assert.equal(reportItem.recommendation, "minimum_not_met");
  } finally {
    if (projectId) await db.delete(projects).where(eq(projects.id, projectId));
    await db.update(communityVotingSettings)
      .set({
        isEnabled: originalSettings.isEnabled,
        requireRewardCampaignForNewListings: originalSettings.requireRewardCampaignForNewListings,
      })
      .where(eq(communityVotingSettings.id, "primary"));
  }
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
    projectId = project.id;
    await db.insert(communityVotingCampaigns).values({
      id: campaignId,
      projectId: project.id,
      ownerUserId: routeTestUserId,
      rewardConfigurationRequired: false,
      status: "approved",
      startsAt: new Date((nowSeconds - 60) * 1_000),
      endsAt: new Date((nowSeconds + 3_600) * 1_000),
      minimumParticipation: 1,
      positiveVoteTarget: 10_000,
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
    let eventReads = 0;
    const client = {
      getBlock: async () => ({ number: 100n }),
      getContractEvents: async () => {
        eventReads += 1;
        return [finalizedLog, unfinalizedLog];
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
    assert.equal(submission.status, "confirmed");
    assert.equal(submission.clerkUserId, null);
    assert.equal(eventReads, 1);

    await indexFinalizedCommunityVotingVotes(db, {
      client: { ...client, getContractEvents: async () => { eventReads += 1; return [finalizedLog]; } },
      readiness: { ...readiness, lastIndexedBlock: 100 },
    });
    const afterRetry = await db.select().from(communityVotingVotes)
      .where(eq(communityVotingVotes.campaignId, campaignId));
    assert.equal(afterRetry.length, 1);
    assert.equal(eventReads, 1);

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
    uniquenessProjectId = uniquenessProject.id;
    const uniquenessCampaignId = randomUUID();
    await db.insert(communityVotingCampaigns).values({
      id: uniquenessCampaignId,
      projectId: uniquenessProject.id,
      ownerUserId: routeTestUserId,
      rewardConfigurationRequired: false,
      status: "approved",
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
    if (projectId) await db.delete(projects).where(eq(projects.id, projectId));
    if (uniquenessProjectId) await db.delete(projects).where(eq(projects.id, uniquenessProjectId));
    await db.update(communityVotingSettings)
      .set({
        contractAddress: originalSettings.contractAddress,
        authorizerAddress: originalSettings.authorizerAddress,
        firstBlock: originalSettings.firstBlock,
        lastIndexedBlock: originalSettings.lastIndexedBlock,
        isEnabled: originalSettings.isEnabled,
        requireRewardCampaignForNewListings: originalSettings.requireRewardCampaignForNewListings,
      })
      .where(eq(communityVotingSettings.id, "primary"));
  }
});
