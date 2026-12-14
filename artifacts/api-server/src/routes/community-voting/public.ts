import { randomUUID } from "node:crypto";
import { Router, type IRouter } from "express";
import { and, count, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { getAddress, isAddress } from "viem";
import {
  CreateCommunityVotingWalletChallengeBody,
  CreateCommunityVotingWalletChallengeResponse,
  CreateCommunityVotingVotePermitBody,
  CreateCommunityVotingVotePermitParams,
  CreateCommunityVotingVotePermitResponse,
  GetCommunityVotingVoteHistoryResponse,
  GetMyCommunityVotingCampaignStatusParams,
  GetMyCommunityVotingCampaignStatusResponse,
  GetPublicCommunityVotingCampaignParams,
  GetPublicCommunityVotingCampaignResponse,
  ListPublicCommunityVotingCampaignsResponse,
  SubmitCommunityVotingVoteBody,
  SubmitCommunityVotingVoteParams,
  SubmitCommunityVotingVoteResponse,
  VerifyCommunityVotingWalletBody,
  VerifyCommunityVotingWalletResponse,
} from "@workspace/api-zod";
import {
  communityVotingAuditLogs,
  communityVotingCampaigns,
  communityVotingGasAccounts,
  communityVotingGasTransactions,
  communityVotingVotePermits,
  communityVotingVoteSubmissions,
  communityVotingVotes,
  communityVotingWalletChallenges,
  communityVotingWalletLinks,
  db,
  projectCampaigns,
  projects,
} from "@workspace/db";
import {
  COMMUNITY_VOTING_CHAIN_ID,
  COMMUNITY_VOTING_REWARD_PAYOUTS_SUPPORTED,
  communityVotingAbi,
  communityVotingCampaignIdToBytes32,
} from "@workspace/community-voting-contract";
import { requireAccount } from "../../lib/authz";
import { hasProjectDeskAccess } from "../../lib/panel-access";
import { ensureCommunityVotingDraft, getCampaignRecommendation, getCommunityVotingVoteCounts, indexFinalizedCommunityVotingVotes } from "../../lib/community-voting-data";
import {
  getCommunityVotingReadiness,
  isCommunityVotingCampaignOpenOnChain,
  inspectCommunityVotingTransaction,
  readOnChainCampaign,
  requireCommunityVotingReady,
  requireTestnetClient,
  signCommunityVotingPermit,
  verifyCommunityVotingWalletSignature,
} from "../../lib/community-voting-chain";
import { HttpError } from "../../middlewares/errors";

const router: IRouter = Router();
const WALLET_CHALLENGE_LIFETIME_MS = 5 * 60 * 1_000;

type PublicCampaignRow = {
  campaign: typeof communityVotingCampaigns.$inferSelect;
  project: typeof projects.$inferSelect;
};

async function verifyCampaignHasOpenOnChainRewardPool(
  row: PublicCampaignRow,
  readiness: Awaited<ReturnType<typeof getCommunityVotingReadiness>>,
): Promise<boolean> {
  const { campaign } = row;
  if (!readiness.ready || !readiness.contractAddress || !campaign.startsAt || !campaign.endsAt
    || !campaign.maxRewardedVotes || !campaign.rewardTokenAddress || !campaign.rewardFundingWallet
    || !campaign.rewardAllocationRaw || !campaign.rewardPerVoteRaw) return false;
  try {
    const onChain = await readOnChainCampaign(
      requireTestnetClient(),
      readiness.contractAddress,
      campaign.id,
    );
    return isCommunityVotingCampaignOpenOnChain(campaign, onChain);
  } catch {
    throw new HttpError(503, "COMMUNITY_VOTING_CHAIN_STATE_UNAVAILABLE", "The current Testnet ballot and funded reward pool could not be verified.");
  }
}

function isCampaignPublic(row: PublicCampaignRow): boolean {
  return row.campaign.status === "approved"
    && row.campaign.isEnabled
    && row.campaign.isPubliclyVisible
    && Boolean(row.campaign.contractConfigTxHash)
    && row.campaign.startsAt !== null
    && row.campaign.endsAt !== null
    && row.campaign.maxRewardedVotes !== null
    && row.project.status === "approved"
    && row.project.isEnabled
    && !row.project.isLocked
    && row.project.isPubliclyVisible
    && row.project.deletedAt === null;
}

async function loadPublicCampaign(campaignId: string): Promise<PublicCampaignRow | null> {
  const [row] = await db.select({
    campaign: communityVotingCampaigns,
    project: projects,
  }).from(communityVotingCampaigns)
    .innerJoin(projects, eq(communityVotingCampaigns.projectId, projects.id))
    .where(eq(communityVotingCampaigns.id, campaignId))
    .limit(1);
  return row ?? null;
}

function publicCampaignRecord(
  row: PublicCampaignRow,
  counts: { yesVotes: number; noVotes: number },
  votingReady: boolean,
  onChainOpen: boolean,
) {
  const { campaign, project } = row;
  const snapshot = project.publishedSnapshot;
  if (!snapshot || !campaign.startsAt || !campaign.endsAt || campaign.maxRewardedVotes === null) {
    throw new HttpError(503, "COMMUNITY_VOTING_CAMPAIGN_INCOMPLETE", "An approved voting campaign is missing required public information.");
  }
  const now = new Date();
  const status = now < campaign.startsAt ? "upcoming" : now < campaign.endsAt ? "running" : "closed";
  const totalVotes = counts.yesVotes + counts.noVotes;
  const rewardPoolExhausted = totalVotes >= campaign.maxRewardedVotes;
  return {
    id: campaign.id,
    projectId: project.id,
    projectName: snapshot.name,
    projectDescription: snapshot.description,
    projectCategory: snapshot.category,
    projectLogoPath: snapshot.logoPath,
    projectWebsite: snapshot.website,
    projectTokenSymbol: snapshot.tokenSymbol,
    status,
    startsAt: campaign.startsAt,
    endsAt: campaign.endsAt,
    rewardAllocation: campaign.rewardAllocation,
    rewardPerVote: campaign.rewardPerVote,
    maxRewardedVotes: campaign.maxRewardedVotes,
    rewardedVotes: totalVotes,
    rewardPoolExhausted,
    yesVotes: counts.yesVotes,
    noVotes: counts.noVotes,
    totalVotes,
    yesVotePercentage: totalVotes === 0 ? 0 : counts.yesVotes / totalVotes * 100,
    noVotePercentage: totalVotes === 0 ? 0 : counts.noVotes / totalVotes * 100,
    recommendation: getCampaignRecommendation(campaign, counts.yesVotes, counts.noVotes),
    isVotingOpen: COMMUNITY_VOTING_REWARD_PAYOUTS_SUPPORTED
      && votingReady
      && campaign.isEnabled
      && status === "running"
      && !rewardPoolExhausted
      && !campaign.finalizedAt
      && !campaign.finalResult
      && onChainOpen,
    finalResult: campaign.finalResult,
    finalizedAt: campaign.finalizedAt,
    chainId: COMMUNITY_VOTING_CHAIN_ID,
  };
}

async function requireCampaignForVoting(campaignId: string): Promise<{
  row: PublicCampaignRow;
  configuration: Awaited<ReturnType<typeof requireCommunityVotingReady>>;
}> {
  if (!COMMUNITY_VOTING_REWARD_PAYOUTS_SUPPORTED) {
    throw new HttpError(
      503,
      "COMMUNITY_VOTING_REWARD_PAYOUTS_UNAVAILABLE",
      "Voting is disabled because the current contract does not fund or pay the configured per-vote reward.",
    );
  }
  const row = await loadPublicCampaign(campaignId);
  if (!row || !isCampaignPublic(row)) {
    throw new HttpError(404, "COMMUNITY_VOTING_CAMPAIGN_NOT_FOUND", "Voting campaign not found.");
  }
  const configuration = await requireCommunityVotingReady();
  return { row, configuration };
}

async function linkedWallet(userId: string) {
  const [link] = await db.select().from(communityVotingWalletLinks)
    .where(eq(communityVotingWalletLinks.clerkUserId, userId))
    .limit(1);
  return link ?? null;
}

async function voteSubmissionRecord(submission: typeof communityVotingVoteSubmissions.$inferSelect) {
  const [vote] = await db.select().from(communityVotingVotes)
    .where(eq(communityVotingVotes.transactionHash, submission.transactionHash))
    .limit(1);
  return SubmitCommunityVotingVoteResponse.parse({
    id: submission.id,
    campaignId: submission.campaignId,
    choice: submission.choice,
    transactionHash: submission.transactionHash,
    status: vote ? "confirmed" : submission.status,
    failureReason: submission.failureReason,
    createdAt: submission.createdAt,
    confirmedAt: vote?.confirmedAt ?? submission.confirmedAt,
    blockNumber: vote?.blockNumber ?? null,
  });
}

router.get("/community-voting/campaigns", async (_req, res): Promise<void> => {
  const readiness = await getCommunityVotingReadiness();
  if (readiness.isEnabled && !readiness.ready) {
    throw new HttpError(503, "COMMUNITY_VOTING_NOT_READY", readiness.blockReason ?? "Testnet voting results are unavailable.");
  }
  if (readiness.ready) await indexFinalizedCommunityVotingVotes();
  const rows = await db.select({
    campaign: communityVotingCampaigns,
    project: projects,
  }).from(communityVotingCampaigns)
    .innerJoin(projects, eq(communityVotingCampaigns.projectId, projects.id))
    .where(and(
      eq(communityVotingCampaigns.status, "approved"),
      eq(communityVotingCampaigns.isEnabled, true),
      eq(communityVotingCampaigns.isPubliclyVisible, true),
    ))
    .orderBy(communityVotingCampaigns.displayOrder, desc(communityVotingCampaigns.updatedAt));
  const counts = await getCommunityVotingVoteCounts(rows.map(({ campaign }) => campaign.id));
  const items = await Promise.all(rows.map(async ({ campaign, project }) => {
    const publicRow: PublicCampaignRow = { campaign, project };
    if (!isCampaignPublic(publicRow)) return null;
    const campaignCounts = counts.get(campaign.id) ?? { yesVotes: 0, noVotes: 0 };
    const onChainOpen = await verifyCampaignHasOpenOnChainRewardPool(publicRow, readiness);
    return publicCampaignRecord(publicRow, campaignCounts, readiness.ready, onChainOpen);
  }));
  res.json(ListPublicCommunityVotingCampaignsResponse.parse({ items: items.filter((item) => item !== null) }));
});

router.get("/community-voting/campaigns/:campaignId", async (req, res): Promise<void> => {
  const { campaignId } = GetPublicCommunityVotingCampaignParams.parse(req.params);
  const readiness = await getCommunityVotingReadiness();
  if (readiness.isEnabled && !readiness.ready) {
    throw new HttpError(503, "COMMUNITY_VOTING_NOT_READY", readiness.blockReason ?? "Testnet voting results are unavailable.");
  }
  if (readiness.ready) await indexFinalizedCommunityVotingVotes();
  const row = await loadPublicCampaign(campaignId);
  if (!row || !isCampaignPublic(row)) {
    throw new HttpError(404, "COMMUNITY_VOTING_CAMPAIGN_NOT_FOUND", "Voting campaign not found.");
  }
  const counts = await getCommunityVotingVoteCounts([row.campaign.id]);
  const onChainOpen = await verifyCampaignHasOpenOnChainRewardPool(row, readiness);
  const result = publicCampaignRecord(row, counts.get(row.campaign.id) ?? { yesVotes: 0, noVotes: 0 }, readiness.ready, onChainOpen);
  res.json(GetPublicCommunityVotingCampaignResponse.parse(result));
});

router.post("/community-voting/wallet-challenges", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  const body = CreateCommunityVotingWalletChallengeBody.parse(req.body);
  if (!isAddress(body.walletAddress)) throw new HttpError(400, "COMMUNITY_VOTING_WALLET_INVALID", "Enter a valid EVM wallet address.");
  const walletAddress = getAddress(body.walletAddress);
  const purpose = body.purpose ?? "vote";
  let gasCampaignId: string | null = null;
  if (purpose === "gas_account") {
    if (!body.projectId || !hasProjectDeskAccess(account)) {
      throw new HttpError(403, "PROJECT_OWNER_ACCESS_REQUIRED", "Project Desk access and a project are required to register its gas wallet.");
    }
    const [project] = await db.select().from(projects).where(eq(projects.id, body.projectId)).limit(1);
    if (!project || project.ownerUserId !== account.clerkUserId || project.isLocked) {
      throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found or unavailable for gas-wallet setup.");
    }
    const campaign = await ensureCommunityVotingDraft(project.id, project.ownerUserId);
    gasCampaignId = campaign.id;
  } else if (body.projectId) {
    throw new HttpError(400, "COMMUNITY_VOTING_WALLET_PURPOSE_INVALID", "Project ID is only accepted for a gas-wallet verification.");
  }
  const now = new Date();
  const [recentChallenges] = await db.select({ count: count() })
    .from(communityVotingWalletChallenges)
    .where(and(
      eq(communityVotingWalletChallenges.clerkUserId, account.clerkUserId),
      gt(communityVotingWalletChallenges.createdAt, new Date(now.getTime() - 60 * 60 * 1_000)),
    ));
  if (Number(recentChallenges?.count ?? 0) >= 20) {
    throw new HttpError(429, "COMMUNITY_VOTING_CHALLENGE_RATE_LIMIT", "Wait before requesting another wallet verification message.");
  }
  const challengeId = randomUUID();
  const expiresAt = new Date(now.getTime() + WALLET_CHALLENGE_LIFETIME_MS);
  const message = [
    purpose === "gas_account"
      ? "Airdrop Launchpad BNB Smart Chain Testnet project gas wallet verification"
      : "Airdrop Launchpad BNB Smart Chain Testnet wallet verification",
    `Address: ${walletAddress}`,
    `Chain ID: ${COMMUNITY_VOTING_CHAIN_ID}`,
    ...(gasCampaignId ? [`Campaign: ${gasCampaignId}`] : []),
    `Challenge: ${challengeId}`,
    `Expires at: ${expiresAt.toISOString()}`,
  ].join("\n");
  await db.transaction(async (tx) => {
    await tx.update(communityVotingWalletChallenges)
      .set({ consumedAt: now })
      .where(and(
        eq(communityVotingWalletChallenges.clerkUserId, account.clerkUserId),
        isNull(communityVotingWalletChallenges.consumedAt),
      ));
    await tx.insert(communityVotingWalletChallenges).values({
      id: challengeId,
      clerkUserId: account.clerkUserId,
      walletAddress,
      purpose,
      campaignId: gasCampaignId,
      message,
      expiresAt,
    });
  });
  res.status(201).json(CreateCommunityVotingWalletChallengeResponse.parse({
    challengeId,
    message,
    expiresAt,
  }));
});

router.post("/community-voting/wallet-links", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  const body = VerifyCommunityVotingWalletBody.parse(req.body);
  const [challenge] = await db.select().from(communityVotingWalletChallenges)
    .where(and(
      eq(communityVotingWalletChallenges.id, body.challengeId),
      eq(communityVotingWalletChallenges.clerkUserId, account.clerkUserId),
    ))
    .limit(1);
  if (!challenge) throw new HttpError(404, "COMMUNITY_VOTING_CHALLENGE_NOT_FOUND", "Wallet verification challenge not found.");
  const now = new Date();
  if (challenge.consumedAt || challenge.expiresAt <= now) {
    throw new HttpError(409, "COMMUNITY_VOTING_CHALLENGE_EXPIRED", "Request a new wallet verification message and sign it before it expires.");
  }
  const validSignature = await verifyCommunityVotingWalletSignature({
    address: challenge.walletAddress,
    message: challenge.message,
    signature: body.signature,
  });
  if (!validSignature) {
    throw new HttpError(403, "COMMUNITY_VOTING_WALLET_SIGNATURE_INVALID", "The signature does not prove ownership of the requested wallet.");
  }

  const walletIdentity = challenge.walletAddress.toLowerCase();
  if (challenge.purpose === "gas_account") {
    if (!challenge.campaignId) throw new HttpError(409, "COMMUNITY_VOTING_GAS_CHALLENGE_INVALID", "The gas-wallet challenge is missing its project context.");
    const [campaign] = await db.select({
      campaign: communityVotingCampaigns,
      project: projects,
    }).from(communityVotingCampaigns)
      .innerJoin(projects, eq(communityVotingCampaigns.projectId, projects.id))
      .where(eq(communityVotingCampaigns.id, challenge.campaignId))
      .limit(1);
    if (!campaign || campaign.project.ownerUserId !== account.clerkUserId || campaign.project.isLocked) {
      throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found or unavailable for gas-wallet setup.");
    }
    await db.transaction(async (tx) => {
      const [lockedChallenge] = await tx.select().from(communityVotingWalletChallenges)
        .where(eq(communityVotingWalletChallenges.id, challenge.id))
        .for("update")
        .limit(1);
      if (!lockedChallenge || lockedChallenge.consumedAt || lockedChallenge.expiresAt <= new Date()) {
        throw new HttpError(409, "COMMUNITY_VOTING_CHALLENGE_EXPIRED", "Request and sign a new gas-wallet verification message.");
      }
      const [duplicateWallet] = await tx.select().from(communityVotingGasAccounts)
        .where(eq(communityVotingGasAccounts.walletIdentity, walletIdentity))
        .limit(1);
      if (duplicateWallet && duplicateWallet.campaignId !== campaign.campaign.id) {
        throw new HttpError(409, "COMMUNITY_VOTING_GAS_WALLET_ALREADY_USED", "Use a separate gas wallet for each project.");
      }
      const [currentGasAccount] = await tx.select().from(communityVotingGasAccounts)
        .where(eq(communityVotingGasAccounts.campaignId, campaign.campaign.id))
        .for("update")
        .limit(1);
      if (currentGasAccount && currentGasAccount.walletIdentity !== walletIdentity) {
        const [history] = await tx.select({ id: communityVotingGasTransactions.id })
          .from(communityVotingGasTransactions)
          .where(eq(communityVotingGasTransactions.campaignId, campaign.campaign.id))
          .limit(1);
        if (history) throw new HttpError(409, "COMMUNITY_VOTING_GAS_WALLET_CHANGE_LOCKED", "This gas wallet already has recorded activity and cannot be replaced.");
      }
      const now = new Date();
      if (currentGasAccount) {
        await tx.update(communityVotingGasAccounts)
          .set({
            walletAddress: challenge.walletAddress,
            walletIdentity,
            currentBalanceWei: "0",
            balanceStatus: "unknown",
            lastCheckedAt: null,
            updatedAt: now,
          })
          .where(eq(communityVotingGasAccounts.id, currentGasAccount.id));
      } else {
        await tx.insert(communityVotingGasAccounts).values({
          campaignId: campaign.campaign.id,
          projectId: campaign.project.id,
          ownerUserId: campaign.project.ownerUserId,
          walletAddress: challenge.walletAddress,
          walletIdentity,
        });
      }
      await tx.update(communityVotingWalletChallenges)
        .set({ consumedAt: now })
        .where(eq(communityVotingWalletChallenges.id, challenge.id));
      await tx.insert(communityVotingAuditLogs).values({
        campaignId: campaign.campaign.id,
        actorUserId: account.clerkUserId,
        action: "owner_verified_project_gas_wallet",
        details: { walletIdentity },
      });
    });
    res.json(VerifyCommunityVotingWalletResponse.parse({
      walletAddress: challenge.walletAddress,
      verifiedAt: new Date(),
    }));
    return;
  }

  await db.transaction(async (tx) => {
    const [lockedChallenge] = await tx.select().from(communityVotingWalletChallenges)
      .where(eq(communityVotingWalletChallenges.id, challenge.id))
      .for("update")
      .limit(1);
    if (!lockedChallenge || lockedChallenge.consumedAt || lockedChallenge.expiresAt <= new Date()) {
      throw new HttpError(409, "COMMUNITY_VOTING_CHALLENGE_EXPIRED", "Request a new wallet verification message and sign it before it expires.");
    }
    const [existingWalletOwner] = await tx.select().from(communityVotingWalletLinks)
      .where(eq(communityVotingWalletLinks.walletIdentity, walletIdentity))
      .limit(1);
    if (existingWalletOwner && existingWalletOwner.clerkUserId !== account.clerkUserId) {
      throw new HttpError(409, "COMMUNITY_VOTING_WALLET_ALREADY_LINKED", "This wallet is already linked to another Airdrop Launchpad account.");
    }
    const [currentLink] = await tx.select().from(communityVotingWalletLinks)
      .where(eq(communityVotingWalletLinks.clerkUserId, account.clerkUserId))
      .for("update")
      .limit(1);
    if (currentLink && currentLink.walletIdentity !== walletIdentity) {
      const [existingVote] = await tx.select({ id: communityVotingVotes.id }).from(communityVotingVotes)
        .where(eq(communityVotingVotes.clerkUserId, account.clerkUserId))
        .limit(1);
      const [pendingSubmission] = await tx.select({ id: communityVotingVoteSubmissions.id })
        .from(communityVotingVoteSubmissions)
        .where(and(
          eq(communityVotingVoteSubmissions.clerkUserId, account.clerkUserId),
          eq(communityVotingVoteSubmissions.status, "pending"),
        ))
        .limit(1);
      const [activePermit] = await tx.select({ id: communityVotingVotePermits.id })
        .from(communityVotingVotePermits)
        .where(and(
          eq(communityVotingVotePermits.clerkUserId, account.clerkUserId),
          gt(communityVotingVotePermits.deadline, new Date()),
          isNull(communityVotingVotePermits.consumedAt),
        ))
        .limit(1);
      if (existingVote || pendingSubmission || activePermit) {
        throw new HttpError(409, "COMMUNITY_VOTING_WALLET_CHANGE_LOCKED", "A verified wallet cannot be changed while it has a vote, a pending transaction, or an active vote permit.");
      }
      await tx.update(communityVotingWalletLinks)
        .set({ walletAddress: challenge.walletAddress, walletIdentity, verifiedAt: now, updatedAt: now })
        .where(eq(communityVotingWalletLinks.id, currentLink.id));
    } else if (!currentLink) {
      await tx.insert(communityVotingWalletLinks).values({
        clerkUserId: account.clerkUserId,
        walletAddress: challenge.walletAddress,
        walletIdentity,
        verifiedAt: now,
      });
    } else {
      await tx.update(communityVotingWalletLinks)
        .set({ walletAddress: challenge.walletAddress, verifiedAt: now, updatedAt: now })
        .where(eq(communityVotingWalletLinks.id, currentLink.id));
    }
    await tx.update(communityVotingWalletChallenges)
      .set({ consumedAt: now })
      .where(eq(communityVotingWalletChallenges.id, challenge.id));
    await tx.insert(communityVotingAuditLogs).values({
      actorUserId: account.clerkUserId,
      action: "user_verified_voting_wallet",
      details: { walletIdentity },
    });
  });
  const [link] = await db.select().from(communityVotingWalletLinks)
    .where(eq(communityVotingWalletLinks.clerkUserId, account.clerkUserId))
    .limit(1);
  if (!link) throw new HttpError(503, "COMMUNITY_VOTING_WALLET_LINK_UNAVAILABLE", "The verified wallet link could not be saved.");
  res.json(VerifyCommunityVotingWalletResponse.parse({
    walletAddress: link.walletAddress,
    verifiedAt: link.verifiedAt,
  }));
});

router.post("/community-voting/campaigns/:campaignId/vote-permits", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  const { campaignId } = CreateCommunityVotingVotePermitParams.parse(req.params);
  const body = CreateCommunityVotingVotePermitBody.parse(req.body);
  const { row, configuration } = await requireCampaignForVoting(campaignId);
  const readiness = configuration.readiness;
  if (!row.campaign.startsAt || !row.campaign.endsAt
    || row.campaign.startsAt > new Date() || row.campaign.endsAt <= new Date()) {
    throw new HttpError(409, "COMMUNITY_VOTING_CLOSED", "This voting campaign is not currently open.");
  }
  const wallet = await linkedWallet(account.clerkUserId);
  if (!wallet) throw new HttpError(403, "COMMUNITY_VOTING_WALLET_REQUIRED", "Verify a BNB Smart Chain Testnet wallet before voting.");
  if (!readiness.contractAddress || !readiness.authorizerAddress) {
    throw new HttpError(503, "COMMUNITY_VOTING_NOT_READY", readiness.blockReason ?? "Testnet voting is not configured.");
  }

  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${row.campaign.id}), hashtext(${account.clerkUserId}))`);
    const now = new Date();
    const [currentWallet] = await tx.select().from(communityVotingWalletLinks)
      .where(eq(communityVotingWalletLinks.clerkUserId, account.clerkUserId))
      .for("update")
      .limit(1);
    if (!currentWallet || currentWallet.walletIdentity !== wallet.walletIdentity) {
      throw new HttpError(409, "COMMUNITY_VOTING_WALLET_CHANGED", "The verified wallet changed. Refresh and verify the current wallet before voting.");
    }
    const [priorVote] = await tx.select({ id: communityVotingVotes.id })
      .from(communityVotingVotes)
      .where(and(
        eq(communityVotingVotes.campaignId, row.campaign.id),
        eq(communityVotingVotes.clerkUserId, account.clerkUserId),
      ))
      .limit(1);
    const [priorSubmission] = await tx.select({ id: communityVotingVoteSubmissions.id })
      .from(communityVotingVoteSubmissions)
      .where(and(
        eq(communityVotingVoteSubmissions.campaignId, row.campaign.id),
        eq(communityVotingVoteSubmissions.clerkUserId, account.clerkUserId),
        inArray(communityVotingVoteSubmissions.status, ["pending", "confirmed"]),
      ))
      .limit(1);
    const [priorPermit] = await tx.select({ id: communityVotingVotePermits.id })
      .from(communityVotingVotePermits)
      .where(and(
        eq(communityVotingVotePermits.campaignId, row.campaign.id),
        eq(communityVotingVotePermits.clerkUserId, account.clerkUserId),
        gt(communityVotingVotePermits.deadline, now),
        isNull(communityVotingVotePermits.consumedAt),
      ))
      .limit(1);
    if (priorVote || priorSubmission) {
      throw new HttpError(409, "COMMUNITY_VOTING_ALREADY_RECORDED", "A vote has already been submitted for this account and campaign.");
    }
    if (priorPermit) {
      throw new HttpError(409, "COMMUNITY_VOTING_PERMIT_ACTIVE", "A vote permit is already active. Submit or let it expire before requesting another.");
    }
    const alreadyVoted = await configuration.client.readContract({
      address: readiness.contractAddress as `0x${string}`,
      abi: communityVotingAbi,
      functionName: "hasVoted",
      args: [communityVotingCampaignIdToBytes32(row.campaign.id), wallet.walletAddress as `0x${string}`],
    });
    if (alreadyVoted) {
      throw new HttpError(409, "COMMUNITY_VOTING_ALREADY_RECORDED", "This wallet has already voted in the Testnet contract.");
    }
    const onChain = await configuration.client.readContract({
      address: readiness.contractAddress as `0x${string}`,
      abi: communityVotingAbi,
      functionName: "getCampaign",
      args: [communityVotingCampaignIdToBytes32(row.campaign.id)],
    });
    if (!row.campaign.rewardTokenAddress || !row.campaign.rewardFundingWallet
      || !row.campaign.rewardAllocationRaw || !row.campaign.rewardPerVoteRaw
      || !onChain[0] || !onChain[1]
      || onChain[2] !== BigInt(Math.floor(row.campaign.startsAt!.getTime() / 1000))
      || onChain[3] !== BigInt(Math.floor(row.campaign.endsAt!.getTime() / 1000))
      || onChain[5] !== row.campaign.maxRewardedVotes
      || onChain[10].toLowerCase() !== row.campaign.rewardTokenAddress.toLowerCase()
      || onChain[11].toLowerCase() !== row.campaign.rewardFundingWallet.toLowerCase()
      || onChain[12] !== BigInt(row.campaign.rewardAllocationRaw)
      || onChain[13] !== BigInt(row.campaign.rewardPerVoteRaw)
      || onChain[15] < BigInt(row.campaign.rewardPerVoteRaw)) {
      throw new HttpError(409, "COMMUNITY_VOTING_CONTRACT_RULES_MISMATCH", "The on-chain rules do not match the approved campaign rules.");
    }
    if (onChain[6] >= onChain[5]) {
      throw new HttpError(409, "COMMUNITY_VOTING_REWARD_POOL_EXHAUSTED", "The E-Voting reward allocation is exhausted; this campaign no longer accepts votes.");
    }
    const signedPermit = await signCommunityVotingPermit({
      campaignId: row.campaign.id,
      walletAddress: wallet.walletAddress,
      choice: body.choice,
      contractAddress: readiness.contractAddress!,
    });
    await tx.insert(communityVotingVotePermits).values({
      campaignId: row.campaign.id,
      clerkUserId: account.clerkUserId,
      walletIdentity: wallet.walletIdentity,
      choice: body.choice,
      deadline: new Date(Number(signedPermit.deadline) * 1_000),
    });
    await tx.insert(communityVotingAuditLogs).values({
      campaignId: row.campaign.id,
      actorUserId: account.clerkUserId,
      action: "user_requested_vote_permit",
      details: { choice: body.choice, walletIdentity: wallet.walletIdentity },
    });
    res.locals.votePermit = signedPermit;
  });

  const permit = res.locals.votePermit as { deadline: string; signature: string };
  res.json(CreateCommunityVotingVotePermitResponse.parse({
    campaignId: row.campaign.id,
    chainCampaignId: communityVotingCampaignIdToBytes32(row.campaign.id),
    chainId: COMMUNITY_VOTING_CHAIN_ID,
    contractAddress: readiness.contractAddress,
    authorizerAddress: readiness.authorizerAddress,
    walletAddress: wallet.walletAddress,
    choice: body.choice,
    deadline: permit.deadline,
    signature: permit.signature,
  }));
});

router.post("/community-voting/campaigns/:campaignId/votes", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  const { campaignId } = SubmitCommunityVotingVoteParams.parse(req.params);
  const body = SubmitCommunityVotingVoteBody.parse(req.body);
  const { row, configuration } = await requireCampaignForVoting(campaignId);
  const readiness = configuration.readiness;
  const wallet = await linkedWallet(account.clerkUserId);
  if (!wallet) throw new HttpError(403, "COMMUNITY_VOTING_WALLET_REQUIRED", "Verify a BNB Smart Chain Testnet wallet before submitting a vote.");
  if (!readiness.contractAddress) throw new HttpError(503, "COMMUNITY_VOTING_NOT_READY", "The Testnet voting contract is not configured.");

  const inspection = await inspectCommunityVotingTransaction({
    transactionHash: body.transactionHash,
    campaignId: row.campaign.id,
    walletAddress: wallet.walletAddress,
    contractAddress: readiness.contractAddress,
    rewardTokenAddress: row.campaign.rewardTokenAddress!,
    rewardAmountRaw: row.campaign.rewardPerVoteRaw!,
    client: configuration.client,
  });
  if (inspection.blockNumber !== null && inspection.blockHash && inspection.gasPayerAddress
    && inspection.gasUsed !== null && inspection.effectiveGasPriceWei !== null
    && inspection.nativeAmountWei !== null && inspection.reason !== "The transaction is not in the finalized chain.") {
    await db.insert(communityVotingGasTransactions).values({
      campaignId: row.campaign.id,
      projectId: row.project.id,
      transactionHash: body.transactionHash.toLowerCase(),
      kind: "vote",
      walletAddress: inspection.gasPayerAddress,
      nativeAmountWei: inspection.nativeAmountWei,
      tokenAmountRaw: inspection.rewardAmountRaw,
      gasUsed: inspection.gasUsed,
      effectiveGasPriceWei: inspection.effectiveGasPriceWei,
      blockNumber: inspection.blockNumber,
      blockHash: inspection.blockHash,
      confirmedAt: new Date(),
    }).onConflictDoNothing();
  }
  const [permit] = await db.select().from(communityVotingVotePermits)
    .where(and(
      eq(communityVotingVotePermits.campaignId, row.campaign.id),
      eq(communityVotingVotePermits.clerkUserId, account.clerkUserId),
      eq(communityVotingVotePermits.walletIdentity, wallet.walletIdentity),
      eq(communityVotingVotePermits.choice, inspection.choice),
    ))
    .orderBy(desc(communityVotingVotePermits.createdAt))
    .limit(1);
  if (!permit) throw new HttpError(403, "COMMUNITY_VOTING_PERMIT_NOT_FOUND", "The transaction does not match a vote permit issued to this account.");

  const [existingByHash] = await db.select().from(communityVotingVoteSubmissions)
    .where(eq(communityVotingVoteSubmissions.transactionHash, body.transactionHash.toLowerCase()))
    .limit(1);
  if (existingByHash) {
    const submission = await voteSubmissionRecord(existingByHash);
    res.status(existingByHash.status === "pending" ? 202 : 200).json(submission);
    return;
  }
  const [existingVote] = await db.select({ id: communityVotingVotes.id })
    .from(communityVotingVotes)
    .where(and(
      eq(communityVotingVotes.campaignId, row.campaign.id),
      eq(communityVotingVotes.clerkUserId, account.clerkUserId),
    ))
    .limit(1);
  const [existingSubmission] = await db.select({ id: communityVotingVoteSubmissions.id })
    .from(communityVotingVoteSubmissions)
    .where(and(
      eq(communityVotingVoteSubmissions.campaignId, row.campaign.id),
      eq(communityVotingVoteSubmissions.clerkUserId, account.clerkUserId),
      inArray(communityVotingVoteSubmissions.status, ["pending", "confirmed"]),
    ))
    .limit(1);
  if (existingVote || existingSubmission) {
    throw new HttpError(409, "COMMUNITY_VOTING_ALREADY_RECORDED", "A vote has already been submitted for this account and campaign.");
  }

  const now = new Date();
  const [submission] = await db.insert(communityVotingVoteSubmissions).values({
    campaignId: row.campaign.id,
    clerkUserId: account.clerkUserId,
    walletAddress: wallet.walletAddress,
    walletIdentity: wallet.walletIdentity,
    choice: inspection.choice,
    transactionHash: body.transactionHash.toLowerCase(),
    status: inspection.state === "failed" ? "failed" : "pending",
    failureReason: inspection.reason,
    updatedAt: now,
  }).returning();
  await db.update(communityVotingVotePermits)
    .set({ consumedAt: now })
    .where(eq(communityVotingVotePermits.id, permit.id));
  if (inspection.state === "confirmed") {
    await indexFinalizedCommunityVotingVotes();
    const [indexedVote] = await db.select().from(communityVotingVotes)
      .where(eq(communityVotingVotes.transactionHash, body.transactionHash.toLowerCase()))
      .limit(1);
    if (indexedVote) {
      await db.update(communityVotingVoteSubmissions)
        .set({ status: "confirmed", failureReason: null, confirmedAt: indexedVote.confirmedAt, updatedAt: new Date() })
        .where(eq(communityVotingVoteSubmissions.id, submission.id));
    }
  }
  const [updated] = await db.select().from(communityVotingVoteSubmissions)
    .where(eq(communityVotingVoteSubmissions.id, submission.id))
    .limit(1);
  const result = await voteSubmissionRecord(updated ?? submission);
  res.status(result.status === "pending" ? 202 : 200).json(SubmitCommunityVotingVoteResponse.parse(result));
});

router.get("/community-voting/me/history", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  const readiness = await getCommunityVotingReadiness();
  if (readiness.ready) await indexFinalizedCommunityVotingVotes();
  const rows = await db.select({
    submission: communityVotingVoteSubmissions,
    campaign: communityVotingCampaigns,
    project: projects,
  }).from(communityVotingVoteSubmissions)
    .innerJoin(communityVotingCampaigns, eq(communityVotingVoteSubmissions.campaignId, communityVotingCampaigns.id))
    .innerJoin(projects, eq(communityVotingCampaigns.projectId, projects.id))
    .where(eq(communityVotingVoteSubmissions.clerkUserId, account.clerkUserId))
    .orderBy(desc(communityVotingVoteSubmissions.createdAt));
  const rewardIds = rows.map(({ campaign }) => campaign.rewardCampaignId).filter((id): id is string => Boolean(id));
  const rewards = rewardIds.length
    ? await db.select().from(projectCampaigns).where(inArray(projectCampaigns.id, rewardIds))
    : [];
  const rewardById = new Map(rewards.map((reward) => [reward.id, reward]));
  const items = await Promise.all(rows.map(async ({ submission, campaign, project }) => {
    const [vote] = await db.select().from(communityVotingVotes)
      .where(eq(communityVotingVotes.transactionHash, submission.transactionHash))
      .limit(1);
    const reward = campaign.rewardCampaignId ? rewardById.get(campaign.rewardCampaignId) : null;
    return {
      campaignId: campaign.id,
      projectName: project.publishedSnapshot?.name ?? project.name,
      rewardCampaignId: campaign.rewardCampaignId,
      rewardCampaignName: reward?.publishedSnapshot?.name ?? reward?.name ?? null,
      rewardTokenSymbol: reward?.publishedSnapshot?.tokenSymbol ?? reward?.tokenSymbol ?? null,
      choice: submission.choice,
      transactionHash: submission.transactionHash,
      status: vote ? "confirmed" : submission.status,
      createdAt: submission.createdAt,
      confirmedAt: vote?.confirmedAt ?? submission.confirmedAt,
    };
  }));
  const wallet = await linkedWallet(account.clerkUserId);
  res.json(GetCommunityVotingVoteHistoryResponse.parse({
    items,
    wallet: wallet ? { walletAddress: wallet.walletAddress, verifiedAt: wallet.verifiedAt } : null,
  }));
});

router.get("/community-voting/me/campaigns/:campaignId", async (req, res): Promise<void> => {
  const account = await requireAccount(req);
  const { campaignId } = GetMyCommunityVotingCampaignStatusParams.parse(req.params);
  const [campaign] = await db.select().from(communityVotingCampaigns)
    .where(eq(communityVotingCampaigns.id, campaignId))
    .limit(1);
  if (!campaign) throw new HttpError(404, "COMMUNITY_VOTING_CAMPAIGN_NOT_FOUND", "Voting campaign not found.");
  const readiness = await getCommunityVotingReadiness();
  if (readiness.ready) await indexFinalizedCommunityVotingVotes();
  const wallet = await linkedWallet(account.clerkUserId);
  const [submission] = await db.select().from(communityVotingVoteSubmissions)
    .where(and(
      eq(communityVotingVoteSubmissions.campaignId, campaignId),
      eq(communityVotingVoteSubmissions.clerkUserId, account.clerkUserId),
    ))
    .orderBy(desc(communityVotingVoteSubmissions.createdAt))
    .limit(1);
  res.json(GetMyCommunityVotingCampaignStatusResponse.parse({
    campaignId,
    wallet: wallet ? { walletAddress: wallet.walletAddress, verifiedAt: wallet.verifiedAt } : null,
    vote: submission ? await voteSubmissionRecord(submission) : null,
  }));
});

export default router;
