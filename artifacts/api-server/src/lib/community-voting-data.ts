import {
  and,
  eq,
  gt,
  inArray,
  sql,
} from "drizzle-orm";
import {
  communityVotingCampaigns,
  communityVotingSettings,
  communityVotingVotePermits,
  communityVotingVoteSubmissions,
  communityVotingVotes,
  db,
  type CommunityVotingCampaign,
} from "@workspace/db";
import {
  communityVotingAbi,
  communityVotingCampaignIdFromBytes32,
  getCommunityVotingRecommendation,
} from "@workspace/community-voting-contract";
import type { PublicClient } from "viem";
import { HttpError } from "../middlewares/errors";
import {
  type CommunityVotingReadiness,
  ensureCommunityVotingSettings,
  requireCommunityVotingReady,
} from "./community-voting-chain";

export async function ensureCommunityVotingDraft(
  projectId: string,
  ownerUserId: string,
  database: typeof db = db,
): Promise<CommunityVotingCampaign> {
  await ensureCommunityVotingSettings(database);
  await database.insert(communityVotingCampaigns)
    .values({
      projectId,
      ownerUserId,
      rewardConfigurationRequired: true,
    })
    .onConflictDoNothing({ target: communityVotingCampaigns.projectId });
  const [campaign] = await database.select().from(communityVotingCampaigns)
    .where(eq(communityVotingCampaigns.projectId, projectId))
    .limit(1);
  if (!campaign) {
    throw new HttpError(503, "COMMUNITY_VOTING_DRAFT_UNAVAILABLE", "The linked voting draft could not be loaded.");
  }
  return campaign;
}

export async function getCommunityVotingVoteCounts(
  campaignIds: string[],
  database: typeof db = db,
): Promise<Map<string, { yesVotes: number; noVotes: number }>> {
  if (campaignIds.length === 0) return new Map();
  const grouped = await database.select({
    campaignId: communityVotingVotes.campaignId,
    choice: communityVotingVotes.choice,
    count: sql<number>`count(*)::int`,
  }).from(communityVotingVotes)
    .where(inArray(communityVotingVotes.campaignId, campaignIds))
    .groupBy(communityVotingVotes.campaignId, communityVotingVotes.choice);
  const counts = new Map<string, { yesVotes: number; noVotes: number }>();
  for (const row of grouped) {
    const existing = counts.get(row.campaignId) ?? { yesVotes: 0, noVotes: 0 };
    if (row.choice === "yes") existing.yesVotes = Number(row.count);
    if (row.choice === "no") existing.noVotes = Number(row.count);
    counts.set(row.campaignId, existing);
  }
  return counts;
}

export function getCampaignRecommendation(
  campaign: CommunityVotingCampaign,
  yesVotes: number,
  noVotes: number,
) {
  return getCommunityVotingRecommendation({
    yesVotes,
    noVotes,
    isFinalized: Boolean(campaign.finalizedAt && campaign.finalResult),
  });
}

export async function indexFinalizedCommunityVotingVotes(
  database: typeof db = db,
  testConfiguration?: {
    client: Pick<PublicClient, "getBlock" | "getContractEvents">;
    readiness: CommunityVotingReadiness;
  },
): Promise<void> {
  const { client, readiness } = testConfiguration ?? await requireCommunityVotingReady(database);
  if (!readiness.contractAddress || readiness.firstBlock === null) {
    throw new HttpError(503, "COMMUNITY_VOTING_NOT_READY", "Testnet voting is not ready to index.");
  }
  const finalizedBlock = await client.getBlock({ blockTag: "finalized" });

  await database.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('community-voting-finalized-indexer'))`);
    const [settings] = await tx.select().from(communityVotingSettings)
      .where(eq(communityVotingSettings.id, "primary"))
      .for("update")
      .limit(1);
    if (!settings || settings.contractAddress?.toLowerCase() !== readiness.contractAddress?.toLowerCase()
      || settings.firstBlock === null) {
      throw new HttpError(409, "COMMUNITY_VOTING_CONFIGURATION_CHANGED", "Voting contract settings changed during event indexing. Retry the request.");
    }

    let nextBlock = Math.max(settings.firstBlock, settings.lastIndexedBlock + 1);
    const finalNumber = Number(finalizedBlock.number);
    if (nextBlock > finalNumber) return;

    const linkedCampaigns = await tx.select().from(communityVotingCampaigns);
    const campaignIds = new Map(linkedCampaigns.map((campaign) => [campaign.id, campaign]));
    while (nextBlock <= finalNumber) {
      const toBlock = Math.min(finalNumber, nextBlock + 1_999);
      let logs;
      let rewardLogs;
      try {
        [logs, rewardLogs] = await Promise.all([
          client.getContractEvents({
            address: readiness.contractAddress as `0x${string}`,
            abi: communityVotingAbi,
            eventName: "VoteCast",
            fromBlock: BigInt(nextBlock),
            toBlock: BigInt(toBlock),
          }),
          client.getContractEvents({
            address: readiness.contractAddress as `0x${string}`,
            abi: communityVotingAbi,
            eventName: "VoteRewardPaid",
            fromBlock: BigInt(nextBlock),
            toBlock: BigInt(toBlock),
          }),
        ]);
      } catch {
        throw new HttpError(503, "COMMUNITY_VOTING_EVENT_INDEX_FAILED", "Finalized voting events could not be read from the Testnet RPC.");
      }

      const rewardByVote = new Map(rewardLogs.flatMap((event) => {
        if (event.transactionHash === null || event.args.campaignId === undefined
          || event.args.voter === undefined || event.args.rewardToken === undefined
          || event.args.amount === undefined) return [];
        const key = `${event.transactionHash.toLowerCase()}:${event.args.campaignId.toLowerCase()}:${event.args.voter.toLowerCase()}`;
        return [[key, { rewardToken: event.args.rewardToken, amount: event.args.amount }] as const];
      }));
      for (const log of logs) {
        if (log.blockNumber === null || log.blockHash === null || log.transactionHash === null || log.logIndex === null) continue;
        if (log.blockNumber > BigInt(toBlock) || log.blockNumber > finalizedBlock.number) continue;
        if (log.args.campaignId === undefined || log.args.voter === undefined || log.args.support === undefined
          || log.args.timestamp === undefined) continue;
        const campaignId = communityVotingCampaignIdFromBytes32(log.args.campaignId);
        const campaign = campaignId ? campaignIds.get(campaignId) : null;
        const voterIdentity = log.args.voter.toLowerCase();
        if (!campaign) continue;
        const rewardKey = `${log.transactionHash.toLowerCase()}:${log.args.campaignId.toLowerCase()}:${voterIdentity}`;
        const reward = rewardByVote.get(rewardKey);
        if (!campaign.rewardTokenAddress || !campaign.rewardPerVoteRaw || !reward
          || reward.rewardToken.toLowerCase() !== campaign.rewardTokenAddress.toLowerCase()
          || reward.amount !== BigInt(campaign.rewardPerVoteRaw)) continue;

        const eventAt = new Date(Number(log.args.timestamp) * 1_000);
        const [permit] = await tx.select({
          id: communityVotingVotePermits.id,
          clerkUserId: communityVotingVotePermits.clerkUserId,
        })
          .from(communityVotingVotePermits)
          .where(and(
            eq(communityVotingVotePermits.campaignId, campaign.id),
            eq(communityVotingVotePermits.walletIdentity, voterIdentity),
            eq(communityVotingVotePermits.choice, log.args.support ? "yes" : "no"),
            gt(communityVotingVotePermits.deadline, eventAt),
          ))
          .limit(1);
        if (!permit) continue;

        const transactionHash = log.transactionHash;
        await tx.insert(communityVotingVotes).values({
          campaignId: campaign.id,
          clerkUserId: permit.clerkUserId,
          walletAddress: log.args.voter,
          walletIdentity: voterIdentity,
          choice: log.args.support ? "yes" : "no",
          transactionHash,
          logIndex: Number(log.logIndex),
          blockNumber: Number(log.blockNumber),
          blockHash: log.blockHash,
          rewardTokenAddress: reward.rewardToken,
          rewardAmountRaw: reward.amount.toString(),
          confirmedAt: eventAt,
        }).onConflictDoNothing();
        await tx.update(communityVotingVoteSubmissions)
          .set({ status: "confirmed", failureReason: null, confirmedAt: eventAt, updatedAt: new Date() })
          .where(and(
            eq(communityVotingVoteSubmissions.campaignId, campaign.id),
            eq(communityVotingVoteSubmissions.walletIdentity, voterIdentity),
            eq(communityVotingVoteSubmissions.transactionHash, transactionHash),
          ));
      }
      nextBlock = toBlock + 1;
    }

    await tx.update(communityVotingSettings)
      .set({ lastIndexedBlock: finalNumber, updatedAt: new Date() })
      .where(eq(communityVotingSettings.id, "primary"));
  });
}
