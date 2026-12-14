import { Router, type IRouter } from "express";
import { and, desc, eq } from "drizzle-orm";
import { decodeFunctionData, parseEventLogs, type Address, type Hex } from "viem";
import {
  RecordCommunityVotingGasApprovalBody,
  RecordCommunityVotingGasApprovalParams,
  RecordCommunityVotingGasApprovalResponse,
  RecordCommunityVotingGasTopUpBody,
  RecordCommunityVotingGasTopUpParams,
  RecordCommunityVotingGasTopUpResponse,
  GetMyCommunityVotingCampaignParams,
  GetMyCommunityVotingCampaignResponse,
  SubmitMyCommunityVotingCampaignParams,
  SubmitMyCommunityVotingCampaignResponse,
  UpdateMyCommunityVotingCampaignBody,
  UpdateMyCommunityVotingCampaignParams,
  UpdateMyCommunityVotingCampaignResponse,
} from "@workspace/api-zod";
import {
  communityVotingAuditLogs,
  communityVotingCampaigns,
  communityVotingGasAccounts,
  communityVotingGasTransactions,
  db,
  projects,
} from "@workspace/db";
import { requireAccount } from "../../lib/authz";
import { hasProjectDeskAccess } from "../../lib/panel-access";
import { ensureCommunityVotingDraft } from "../../lib/community-voting-data";
import { requireTestnetClient } from "../../lib/community-voting-chain";
import { inspectCommunityVotingFunding, readVerifiedCampaignRewardRemainder, requireExpectedRewardFunding } from "../../lib/community-voting-rewards";
import {
  communityVotingAbi,
  communityVotingCampaignIdToBytes32,
  communityVotingTokenAbi,
} from "@workspace/community-voting-contract";
import { calculateRewardVoteLimit } from "../../lib/campaign-tasks";
import { HttpError } from "../../middlewares/errors";

const router: IRouter = Router();

async function requireOwnedProject(req: Parameters<typeof requireAccount>[0], projectId: string) {
  const account = await requireAccount(req);
  if (!hasProjectDeskAccess(account)) {
    throw new HttpError(403, "PROJECT_OWNER_ACCESS_REQUIRED", "Admin approval is required before you can use Project Desk.");
  }
  const [project] = await db.select().from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!project || (project.ownerUserId !== account.clerkUserId && account.role !== "super_admin")) {
    throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  }
  return { account, project };
}

async function ownerResponse(projectId: string) {
  const [project] = await db.select().from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!project) throw new HttpError(404, "PROJECT_NOT_FOUND", "Project not found.");
  const campaign = await ensureCommunityVotingDraft(project.id, project.ownerUserId);
  const [gasAccount] = await db.select().from(communityVotingGasAccounts)
    .where(eq(communityVotingGasAccounts.campaignId, campaign.id))
    .limit(1);
  let balanceWei: string | null = null;
  let balanceStatus = gasAccount?.balanceStatus ?? "unknown";
  let lastCheckedAt = gasAccount?.lastCheckedAt ?? null;
  if (gasAccount) {
    try {
      const client = requireTestnetClient();
      if (await client.getChainId() !== 97) throw new Error("RPC is not BNB Smart Chain Testnet.");
      const balance = await client.getBalance({ address: gasAccount.walletAddress as Address });
      balanceWei = balance.toString();
      balanceStatus = balance > 0n ? "funded" : "empty";
      lastCheckedAt = new Date();
      await db.update(communityVotingGasAccounts)
        .set({ currentBalanceWei: balanceWei, balanceStatus, lastCheckedAt, updatedAt: lastCheckedAt })
        .where(eq(communityVotingGasAccounts.id, gasAccount.id));
    } catch {
      balanceStatus = "read_failed";
      await db.update(communityVotingGasAccounts)
        .set({ balanceStatus, updatedAt: new Date() })
        .where(eq(communityVotingGasAccounts.id, gasAccount.id));
    }
  }
  const gasTransactions = gasAccount ? await db.select().from(communityVotingGasTransactions)
    .where(eq(communityVotingGasTransactions.campaignId, campaign.id))
    .orderBy(desc(communityVotingGasTransactions.confirmedAt))
    .limit(50) : [];
  const totalReceivedWei = gasTransactions
    .filter((transaction) => transaction.kind === "top_up")
    .reduce((total, transaction) => total + BigInt(transaction.nativeAmountWei), 0n);
  const totalGasSpentWei = gasTransactions
    .reduce((total, transaction) => total + BigInt(transaction.gasUsed ?? 0) * BigInt(transaction.effectiveGasPriceWei ?? 0), 0n);
  const rewardTokenAddress = project.publishedSnapshot?.tokenContractAddress ?? project.tokenContractAddress;
  const fundingStatus = gasAccount ? await inspectCommunityVotingFunding({
    rewardTokenAddress: rewardTokenAddress?.trim() || null,
    fundingOwnerAddress: gasAccount.walletAddress,
    rewardAllocation: campaign.rewardAllocation,
    rewardPerVote: campaign.rewardPerVote,
  }) : null;
    const contractCampaignCreated = Boolean(campaign.contractConfigTxHash && campaign.rewardTokenAddress && campaign.rewardAllocationRaw);
    const remainingRewardRaw = gasAccount && contractCampaignCreated
    ? await readVerifiedCampaignRewardRemainder({
      campaignId: campaign.id,
      contractAddress: fundingStatus?.votingContractAddress ?? null,
      rewardTokenAddress: campaign.rewardTokenAddress,
      fundingOwnerAddress: campaign.rewardFundingWallet,
      rewardAllocationRaw: campaign.rewardAllocationRaw,
      rewardPerVoteRaw: campaign.rewardPerVoteRaw,
    })
    : null;
  return GetMyCommunityVotingCampaignResponse.parse({
    campaign: {
      id: campaign.id,
      projectId: project.id,
      projectName: project.publishedSnapshot?.name ?? project.name,
      status: campaign.status,
      startsAt: campaign.startsAt,
      endsAt: campaign.endsAt,
      rewardAllocation: campaign.rewardAllocation,
      rewardPerVote: campaign.rewardPerVote,
      rewardTokenSymbol: project.publishedSnapshot?.tokenSymbol ?? project.tokenSymbol,
      maxRewardedVotes: campaign.maxRewardedVotes,
      isEnabled: campaign.isEnabled,
      isPubliclyVisible: campaign.isPubliclyVisible,
      contractCampaignCreated,
      finalResult: campaign.finalResult,
      finalizedAt: campaign.finalizedAt,
      reviewReason: campaign.reviewReason,
      submittedAt: campaign.submittedAt,
      reviewedAt: campaign.reviewedAt,
      gasAccount: gasAccount ? {
        walletAddress: gasAccount.walletAddress,
        balanceWei,
        balanceStatus,
        lastCheckedAt,
        ...(fundingStatus
          ? contractCampaignCreated ? { ...fundingStatus, fundingStatus: "escrowed" as const } : fundingStatus
          : {}),
        remainingRewardRaw,
        canReturnRewardRemainder: Boolean(campaign.finalizedAt && remainingRewardRaw && BigInt(remainingRewardRaw) > 0n),
        totalReceivedWei: totalReceivedWei.toString(),
        totalGasSpentWei: totalGasSpentWei.toString(),
        transactions: gasTransactions.map((transaction) => ({
          id: transaction.id,
          kind: transaction.kind,
          transactionHash: transaction.transactionHash,
          walletAddress: transaction.walletAddress,
          nativeAmountWei: transaction.nativeAmountWei,
          tokenAmountRaw: transaction.tokenAmountRaw,
          gasUsed: transaction.gasUsed,
          effectiveGasPriceWei: transaction.effectiveGasPriceWei,
          confirmedAt: transaction.confirmedAt,
        })),
      } : null,
      updatedAt: campaign.updatedAt,
    },
  });
}

router.get("/project-desk/projects/:projectId/community-voting", async (req, res): Promise<void> => {
  const { projectId } = GetMyCommunityVotingCampaignParams.parse(req.params);
  await requireOwnedProject(req, projectId);
  await ensureCommunityVotingDraftsForProject(projectId);
  res.json(await ownerResponse(projectId));
});

router.put("/project-desk/projects/:projectId/community-voting", async (req, res): Promise<void> => {
  const { projectId } = UpdateMyCommunityVotingCampaignParams.parse(req.params);
  const body = UpdateMyCommunityVotingCampaignBody.parse(req.body);
  const { account, project } = await requireOwnedProject(req, projectId);
  const campaign = await ensureCommunityVotingDraft(project.id, project.ownerUserId);

  if (project.isLocked) throw new HttpError(423, "PROJECT_LOCKED", "This project is locked and cannot be edited.");
  if (!["draft", "changes_requested"].includes(campaign.status)) {
    throw new HttpError(409, "COMMUNITY_VOTING_DRAFT_NOT_EDITABLE", "Only a draft or a draft returned for changes can be edited.");
  }
  let maxRewardedVotes: number;
  try {
    maxRewardedVotes = calculateRewardVoteLimit(body.rewardAllocation, body.rewardPerVote);
  } catch (error) {
    throw new HttpError(400, "COMMUNITY_VOTING_REWARD_CONFIGURATION_INVALID",
      error instanceof Error ? error.message : "Set a positive per-vote reward covered by the total allocation.");
  }

  const changedRules = campaign.rewardAllocation !== body.rewardAllocation
    || campaign.rewardPerVote !== body.rewardPerVote;
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(communityVotingCampaigns)
      .set({
        rewardAllocation: body.rewardAllocation,
        rewardPerVote: body.rewardPerVote,
        rewardTokenAddress: changedRules ? null : campaign.rewardTokenAddress,
        rewardFundingWallet: changedRules ? null : campaign.rewardFundingWallet,
        rewardTokenDecimals: changedRules ? null : campaign.rewardTokenDecimals,
        rewardAllocationRaw: changedRules ? null : campaign.rewardAllocationRaw,
        rewardPerVoteRaw: changedRules ? null : campaign.rewardPerVoteRaw,
        maxRewardedVotes,
        status: "draft",
        isEnabled: false,
        isPubliclyVisible: false,
        contractConfigTxHash: changedRules ? null : campaign.contractConfigTxHash,
        contractConfiguredAt: changedRules ? null : campaign.contractConfiguredAt,
        reviewReason: null,
        reviewedBy: null,
        reviewedAt: null,
        submittedAt: null,
        updatedAt: now,
      })
      .where(eq(communityVotingCampaigns.id, campaign.id));
    await tx.insert(communityVotingAuditLogs).values({
      campaignId: campaign.id,
      actorUserId: account.clerkUserId,
      action: "owner_updated_draft",
      details: {
        rewardAllocation: body.rewardAllocation,
        rewardPerVote: body.rewardPerVote,
        maxRewardedVotes,
      },
    });
  });
  res.json(await ownerResponse(projectId));
});

router.post("/project-desk/projects/:projectId/community-voting/submit", async (req, res): Promise<void> => {
  const { projectId } = SubmitMyCommunityVotingCampaignParams.parse(req.params);
  const { account, project } = await requireOwnedProject(req, projectId);
  const campaign = await ensureCommunityVotingDraft(project.id, project.ownerUserId);
  if (project.isLocked) throw new HttpError(423, "PROJECT_LOCKED", "This project is locked and cannot be submitted.");
  if (project.status !== "approved" || project.deletedAt !== null) {
    throw new HttpError(409, "PROJECT_NOT_PUBLIC", "The project listing must be approved before its voting draft can be submitted.");
  }
  if (!["draft", "changes_requested"].includes(campaign.status)) {
    throw new HttpError(409, "COMMUNITY_VOTING_DRAFT_NOT_SUBMITTABLE", "Only a draft or a draft returned for changes can be submitted.");
  }
  try {
    calculateRewardVoteLimit(campaign.rewardAllocation, campaign.rewardPerVote);
  } catch (error) {
    throw new HttpError(400, "COMMUNITY_VOTING_DRAFT_INCOMPLETE",
      error instanceof Error ? error.message : "Set a positive per-vote reward covered by the total allocation.");
  }
  const [gasAccount] = await db.select().from(communityVotingGasAccounts)
    .where(eq(communityVotingGasAccounts.campaignId, campaign.id))
    .limit(1);
  if (!gasAccount) {
    throw new HttpError(409, "COMMUNITY_VOTING_GAS_WALLET_REQUIRED", "Verify the project gas wallet and fund it with the project token allocation before review.");
  }
  const tokenAddress = project.publishedSnapshot?.tokenContractAddress ?? project.tokenContractAddress;
  const fundingStatus = await inspectCommunityVotingFunding({
    rewardTokenAddress: tokenAddress?.trim() || null,
    fundingOwnerAddress: gasAccount.walletAddress,
    rewardAllocation: campaign.rewardAllocation,
    rewardPerVote: campaign.rewardPerVote,
  });
  const funding = requireExpectedRewardFunding({
    ...fundingStatus,
    fundingOwnerAddress: gasAccount.walletAddress,
  });

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(communityVotingCampaigns)
      .set({
        status: "review_pending",
        rewardTokenAddress: funding.rewardTokenAddress,
        rewardFundingWallet: funding.fundingOwnerAddress,
        rewardTokenDecimals: funding.rewardTokenDecimals,
        rewardAllocationRaw: funding.rewardAllocationRaw.toString(),
        rewardPerVoteRaw: funding.rewardPerVoteRaw.toString(),
        isEnabled: false,
        isPubliclyVisible: false,
        reviewReason: null,
        submittedAt: now,
        reviewedBy: null,
        reviewedAt: null,
        updatedAt: now,
      })
      .where(eq(communityVotingCampaigns.id, campaign.id));
    await tx.insert(communityVotingAuditLogs).values({
      campaignId: campaign.id,
      actorUserId: account.clerkUserId,
      action: "owner_submitted_draft",
      details: {
        projectId,
        rewardAllocation: campaign.rewardAllocation,
        rewardPerVote: campaign.rewardPerVote,
        rewardTokenAddress: funding.rewardTokenAddress,
        rewardFundingWallet: funding.fundingOwnerAddress,
        rewardAllocationRaw: funding.rewardAllocationRaw.toString(),
        rewardPerVoteRaw: funding.rewardPerVoteRaw.toString(),
      },
    });
  });
  res.json(SubmitMyCommunityVotingCampaignResponse.parse({ campaign: await ownerResponse(projectId).then((result) => result.campaign) }));
});

router.post("/project-desk/projects/:projectId/community-voting/gas-top-ups", async (req, res): Promise<void> => {
  const { projectId } = RecordCommunityVotingGasTopUpParams.parse(req.params);
  const { transactionHash } = RecordCommunityVotingGasTopUpBody.parse(req.body);
  const { account, project } = await requireOwnedProject(req, projectId);
  if (project.ownerUserId !== account.clerkUserId) {
    throw new HttpError(403, "PROJECT_OWNER_REQUIRED", "Only the verified project owner can record this gas-wallet top-up.");
  }
  const campaign = await ensureCommunityVotingDraft(project.id, project.ownerUserId);
  const [gasAccount] = await db.select().from(communityVotingGasAccounts)
    .where(eq(communityVotingGasAccounts.campaignId, campaign.id))
    .limit(1);
  if (!gasAccount) throw new HttpError(409, "COMMUNITY_VOTING_GAS_WALLET_REQUIRED", "Verify a dedicated project gas wallet before recording a top-up.");

  const client = requireTestnetClient();
  if (await client.getChainId() !== 97) throw new HttpError(503, "COMMUNITY_VOTING_WRONG_CHAIN", "The configured RPC is not BNB Smart Chain Testnet.");
  let transaction;
  let receipt;
  try {
    transaction = await client.getTransaction({ hash: transactionHash as `0x${string}` });
    receipt = await client.getTransactionReceipt({ hash: transactionHash as `0x${string}` });
  } catch {
    throw new HttpError(409, "COMMUNITY_VOTING_GAS_TOP_UP_PENDING", "The top-up transaction is not confirmed on BNB Smart Chain Testnet yet.");
  }
  if (transaction.chainId !== 97
    || transaction.to?.toLowerCase() !== gasAccount.walletIdentity
    || transaction.value <= 0n
    || receipt.status !== "success") {
    throw new HttpError(409, "COMMUNITY_VOTING_GAS_TOP_UP_INVALID", "The finalized transaction must send native BNB to this project's verified gas wallet.");
  }
  const finalized = await client.getBlock({ blockTag: "finalized" });
  if (receipt.blockNumber > finalized.number) {
    throw new HttpError(409, "COMMUNITY_VOTING_GAS_TOP_UP_PENDING", "Wait for Testnet finality, then retry the top-up hash.");
  }
  const canonicalBlock = await client.getBlock({ blockNumber: receipt.blockNumber });
  if (canonicalBlock.hash !== receipt.blockHash) {
    throw new HttpError(409, "COMMUNITY_VOTING_GAS_TOP_UP_REORGED", "This top-up is not in the finalized Testnet chain.");
  }
  const normalizedHash = transactionHash.toLowerCase();
  const [existing] = await db.select().from(communityVotingGasTransactions)
    .where(eq(communityVotingGasTransactions.transactionHash, normalizedHash))
    .limit(1);
  if (existing && (existing.campaignId !== campaign.id || existing.kind !== "top_up")) {
    throw new HttpError(409, "COMMUNITY_VOTING_GAS_TOP_UP_ALREADY_USED", "This transaction is already recorded for another gas activity.");
  }
  if (!existing) {
    await db.insert(communityVotingGasTransactions).values({
      campaignId: campaign.id,
      projectId: project.id,
      transactionHash: normalizedHash,
      kind: "top_up",
      walletAddress: transaction.from,
      nativeAmountWei: transaction.value.toString(),
      tokenAmountRaw: null,
      gasUsed: Number(receipt.gasUsed),
      effectiveGasPriceWei: receipt.effectiveGasPrice.toString(),
      blockNumber: Number(receipt.blockNumber),
      blockHash: receipt.blockHash,
      confirmedAt: new Date(Number(canonicalBlock.timestamp) * 1_000),
    }).onConflictDoNothing();
  }
  const balance = await client.getBalance({ address: gasAccount.walletAddress as Address });
  const checkedAt = new Date();
  await db.update(communityVotingGasAccounts)
    .set({
      currentBalanceWei: balance.toString(),
      balanceStatus: balance > 0n ? "funded" : "empty",
      lastCheckedAt: checkedAt,
      updatedAt: checkedAt,
    })
    .where(eq(communityVotingGasAccounts.id, gasAccount.id));
  res.json(RecordCommunityVotingGasTopUpResponse.parse(await ownerResponse(projectId)));
});

router.post("/project-desk/projects/:projectId/community-voting/gas-approvals", async (req, res): Promise<void> => {
  const { projectId } = RecordCommunityVotingGasApprovalParams.parse(req.params);
  const { transactionHash } = RecordCommunityVotingGasApprovalBody.parse(req.body);
  const { account, project } = await requireOwnedProject(req, projectId);
  if (project.ownerUserId !== account.clerkUserId) {
    throw new HttpError(403, "PROJECT_OWNER_REQUIRED", "Only the verified project owner can record this reward-pool approval.");
  }
  const campaign = await ensureCommunityVotingDraft(project.id, project.ownerUserId);
  const [gasAccount] = await db.select().from(communityVotingGasAccounts)
    .where(eq(communityVotingGasAccounts.campaignId, campaign.id))
    .limit(1);
  if (!gasAccount) throw new HttpError(409, "COMMUNITY_VOTING_GAS_WALLET_REQUIRED", "Verify the project gas wallet before approving token rewards.");
  const tokenAddress = project.publishedSnapshot?.tokenContractAddress ?? project.tokenContractAddress;
  const funding = await inspectCommunityVotingFunding({
    rewardTokenAddress: tokenAddress?.trim() || null,
    fundingOwnerAddress: gasAccount.walletAddress,
    rewardAllocation: campaign.rewardAllocation,
    rewardPerVote: campaign.rewardPerVote,
  });
  if (!funding.rewardTokenAddress || !funding.votingContractAddress || !funding.rewardAllocationRaw) {
    throw new HttpError(409, "COMMUNITY_VOTING_REWARD_FUNDING_NOT_CONFIGURED", "A verified version 3 voting contract and project token are required before token approval.");
  }

  const client = requireTestnetClient();
  if (await client.getChainId() !== 97) throw new HttpError(503, "COMMUNITY_VOTING_WRONG_CHAIN", "The configured RPC is not BNB Smart Chain Testnet.");
  let transaction;
  let receipt;
  try {
    transaction = await client.getTransaction({ hash: transactionHash as Hex });
    receipt = await client.getTransactionReceipt({ hash: transactionHash as Hex });
  } catch {
    throw new HttpError(409, "COMMUNITY_VOTING_APPROVAL_PENDING", "The token approval is not confirmed on BNB Smart Chain Testnet yet.");
  }
  if (transaction.chainId !== 97
    || transaction.from.toLowerCase() !== gasAccount.walletIdentity
    || transaction.to?.toLowerCase() !== funding.rewardTokenAddress.toLowerCase()
    || receipt.status !== "success") {
    throw new HttpError(409, "COMMUNITY_VOTING_APPROVAL_INVALID", "The transaction must be a successful token approval sent by the verified project gas wallet.");
  }
  let decoded;
  try {
    decoded = decodeFunctionData({ abi: communityVotingTokenAbi, data: transaction.input });
  } catch {
    throw new HttpError(409, "COMMUNITY_VOTING_APPROVAL_INVALID", "The transaction is not a valid token approval.");
  }
  if (decoded.functionName !== "approve"
    || decoded.args[0].toLowerCase() !== funding.votingContractAddress.toLowerCase()
    || (decoded.args[1] !== 0n && decoded.args[1] !== BigInt(funding.rewardAllocationRaw))) {
    throw new HttpError(409, "COMMUNITY_VOTING_APPROVAL_INVALID", "Approval must target the verified voting contract and be zero-reset or the exact allocation.");
  }
  const finalized = await client.getBlock({ blockTag: "finalized" });
  if (receipt.blockNumber > finalized.number) {
    throw new HttpError(409, "COMMUNITY_VOTING_APPROVAL_PENDING", "Wait for the approval to reach finalized Testnet status, then retry.");
  }
  const canonical = await client.getBlock({ blockNumber: receipt.blockNumber });
  if (canonical.hash !== receipt.blockHash) {
    throw new HttpError(409, "COMMUNITY_VOTING_APPROVAL_REORGED", "The approval is not in the finalized canonical Testnet chain.");
  }
  const normalizedHash = transactionHash.toLowerCase();
  const [existing] = await db.select().from(communityVotingGasTransactions)
    .where(eq(communityVotingGasTransactions.transactionHash, normalizedHash))
    .limit(1);
  if (existing && (existing.campaignId !== campaign.id || existing.kind !== "owner_approval")) {
    throw new HttpError(409, "COMMUNITY_VOTING_APPROVAL_ALREADY_USED", "This transaction is already recorded for another gas activity.");
  }
  if (!existing) {
    await db.insert(communityVotingGasTransactions).values({
      campaignId: campaign.id,
      projectId: project.id,
      transactionHash: normalizedHash,
      kind: "owner_approval",
      walletAddress: transaction.from,
      nativeAmountWei: transaction.value.toString(),
      tokenAmountRaw: decoded.args[1].toString(),
      gasUsed: Number(receipt.gasUsed),
      effectiveGasPriceWei: receipt.effectiveGasPrice.toString(),
      blockNumber: Number(receipt.blockNumber),
      blockHash: receipt.blockHash,
      confirmedAt: new Date(Number(canonical.timestamp) * 1_000),
    }).onConflictDoNothing();
    await db.insert(communityVotingAuditLogs).values({
      campaignId: campaign.id,
      actorUserId: account.clerkUserId,
      action: "owner_recorded_testnet_reward_approval",
      details: { transactionHash: normalizedHash, approvedAmountRaw: decoded.args[1].toString() },
    });
  }
  res.json(await RecordCommunityVotingGasApprovalResponse.parse(await ownerResponse(projectId)));
});

router.post("/project-desk/projects/:projectId/community-voting/reward-returns", async (req, res): Promise<void> => {
  const { projectId } = RecordCommunityVotingGasApprovalParams.parse(req.params);
  const { transactionHash } = RecordCommunityVotingGasApprovalBody.parse(req.body);
  const { account, project } = await requireOwnedProject(req, projectId);
  if (project.ownerUserId !== account.clerkUserId) {
    throw new HttpError(403, "PROJECT_OWNER_REQUIRED", "Only the verified project owner can return unused reward tokens.");
  }
  const campaign = await ensureCommunityVotingDraft(project.id, project.ownerUserId);
  if (!campaign.finalizedAt || !campaign.contractConfigTxHash || !campaign.rewardTokenAddress
    || !campaign.rewardFundingWallet || !campaign.rewardAllocationRaw || !campaign.rewardPerVoteRaw) {
    throw new HttpError(409, "COMMUNITY_VOTING_REWARD_NOT_CLOSED", "Unused rewards can be returned only after a verified campaign closes.");
  }
  const [gasAccount] = await db.select().from(communityVotingGasAccounts)
    .where(eq(communityVotingGasAccounts.campaignId, campaign.id))
    .limit(1);
  if (!gasAccount || gasAccount.walletIdentity !== campaign.rewardFundingWallet.toLowerCase()) {
    throw new HttpError(409, "COMMUNITY_VOTING_GAS_WALLET_MISMATCH", "The verified project owner wallet does not match the funded campaign.");
  }
  const funding = await inspectCommunityVotingFunding({
    rewardTokenAddress: campaign.rewardTokenAddress,
    fundingOwnerAddress: campaign.rewardFundingWallet,
    rewardAllocation: campaign.rewardAllocation,
    rewardPerVote: campaign.rewardPerVote,
  });
  if (!funding.votingContractAddress) throw new HttpError(503, "COMMUNITY_VOTING_NOT_CONFIGURED", "The verified Testnet voting contract is not available.");
  const client = requireTestnetClient();
  if (await client.getChainId() !== 97) throw new HttpError(503, "COMMUNITY_VOTING_WRONG_CHAIN", "The configured RPC is not BNB Smart Chain Testnet.");
  let transaction;
  let receipt;
  try {
    transaction = await client.getTransaction({ hash: transactionHash as Hex });
    receipt = await client.getTransactionReceipt({ hash: transactionHash as Hex });
  } catch {
    throw new HttpError(409, "COMMUNITY_VOTING_REWARD_RETURN_PENDING", "The reward return is not confirmed on BNB Smart Chain Testnet yet.");
  }
  if (transaction.chainId !== 97
    || transaction.from.toLowerCase() !== gasAccount.walletIdentity
    || transaction.to?.toLowerCase() !== funding.votingContractAddress.toLowerCase()
    || receipt.status !== "success") {
    throw new HttpError(409, "COMMUNITY_VOTING_REWARD_RETURN_INVALID", "The transaction must be a successful unused-reward return from the verified owner wallet.");
  }
  let decoded;
  try {
    decoded = decodeFunctionData({ abi: communityVotingAbi, data: transaction.input });
  } catch {
    throw new HttpError(409, "COMMUNITY_VOTING_REWARD_RETURN_INVALID", "The transaction is not a valid contract reward-return call.");
  }
  if (decoded.functionName !== "withdrawUnusedReward"
    || decoded.args[0].toLowerCase() !== communityVotingCampaignIdToBytes32(campaign.id).toLowerCase()) {
    throw new HttpError(409, "COMMUNITY_VOTING_REWARD_RETURN_INVALID", "The transaction does not return unused rewards for this campaign.");
  }
  const returnEvent = parseEventLogs({
    abi: communityVotingAbi,
    logs: receipt.logs,
    eventName: "RewardRemainderReturned",
    strict: false,
  }).find((event) => event.args.campaignId?.toLowerCase() === communityVotingCampaignIdToBytes32(campaign.id).toLowerCase()
    && event.args.fundingOwner?.toLowerCase() === gasAccount.walletIdentity
    && event.args.rewardToken?.toLowerCase() === campaign.rewardTokenAddress?.toLowerCase()
    && event.args.amount !== undefined
    && event.args.amount > 0n);
  const returnedAmount = returnEvent?.args.amount;
  if (!returnEvent || returnedAmount === undefined || returnedAmount <= 0n) {
    throw new HttpError(409, "COMMUNITY_VOTING_REWARD_RETURN_INVALID", "The transaction did not return a positive reward remainder to the verified owner.");
  }
  const finalized = await client.getBlock({ blockTag: "finalized" });
  if (receipt.blockNumber > finalized.number) {
    throw new HttpError(409, "COMMUNITY_VOTING_REWARD_RETURN_PENDING", "Wait for the reward return to reach finalized Testnet status, then retry.");
  }
  const canonical = await client.getBlock({ blockNumber: receipt.blockNumber });
  if (canonical.hash !== receipt.blockHash) {
    throw new HttpError(409, "COMMUNITY_VOTING_REWARD_RETURN_REORGED", "The reward return is not in the finalized canonical Testnet chain.");
  }
  const normalizedHash = transactionHash.toLowerCase();
  const [existing] = await db.select().from(communityVotingGasTransactions)
    .where(eq(communityVotingGasTransactions.transactionHash, normalizedHash))
    .limit(1);
  if (existing && (existing.campaignId !== campaign.id || existing.kind !== "reward_return")) {
    throw new HttpError(409, "COMMUNITY_VOTING_REWARD_RETURN_ALREADY_USED", "This transaction is already recorded for another gas activity.");
  }
  if (!existing) {
    await db.insert(communityVotingGasTransactions).values({
      campaignId: campaign.id,
      projectId: project.id,
      transactionHash: normalizedHash,
      kind: "reward_return",
      walletAddress: transaction.from,
      nativeAmountWei: transaction.value.toString(),
      tokenAmountRaw: returnedAmount.toString(),
      gasUsed: Number(receipt.gasUsed),
      effectiveGasPriceWei: receipt.effectiveGasPrice.toString(),
      blockNumber: Number(receipt.blockNumber),
      blockHash: receipt.blockHash,
      confirmedAt: new Date(Number(canonical.timestamp) * 1_000),
    }).onConflictDoNothing();
    await db.insert(communityVotingAuditLogs).values({
      campaignId: campaign.id,
      actorUserId: account.clerkUserId,
      action: "owner_returned_unused_testnet_reward",
      details: { transactionHash: normalizedHash, amountRaw: returnedAmount.toString() },
    });
  }
  res.json(await RecordCommunityVotingGasApprovalResponse.parse(await ownerResponse(projectId)));
});

async function ensureCommunityVotingDraftsForProject(projectId: string) {
  const [project] = await db.select({ id: projects.id, ownerUserId: projects.ownerUserId }).from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (project) await ensureCommunityVotingDraft(project.id, project.ownerUserId);
}

export default router;
