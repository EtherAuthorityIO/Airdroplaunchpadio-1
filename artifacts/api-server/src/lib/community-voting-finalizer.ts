import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  adminActivity,
  appUsers,
  browserPushNotifications,
  browserPushSubscriptions,
  communityVotingCampaigns,
  communityVotingAdminWorkItems,
  communityVotingVotes,
  db,
  inAppNotifications,
  projects,
} from "@workspace/db";
import { getCommunityVotingVoteCounts, indexFinalizedCommunityVotingVotes } from "./community-voting-data";
import { getCommunityVotingReadiness, readOnChainCampaign, requireCommunityVotingConfiguration } from "./community-voting-chain";
import { enqueuePushNotification, pushSettingsDto, readPushSettings } from "./browser-push-service";
import { logger } from "./logger";

const INTERVAL_MS = 15_000;

export function calculateFinalCommunityVotingResult(yesVotes: number, noVotes: number): "approved" | "rejected" {
  return yesVotes > noVotes ? "approved" : "rejected";
}

export function getCommunityVotingClosureReason(input: {
  now: Date;
  finalizedBlockTimestamp: bigint;
  startsAt: Date | null;
  endsAt: Date | null;
  totalVotes: number;
  maxRewardedVotes: number | null;
}): "reward_pool_exhausted" | "duration_elapsed" | null {
  if (input.maxRewardedVotes !== null && input.totalVotes >= input.maxRewardedVotes) return "reward_pool_exhausted";
  if (!input.endsAt || !input.startsAt) return null;
  const endedAt = BigInt(Math.floor(input.endsAt.getTime() / 1_000));
  const startsAt = BigInt(Math.floor(input.startsAt.getTime() / 1_000));
  return input.endsAt <= input.now && endedAt <= input.finalizedBlockTimestamp && startsAt <= input.finalizedBlockTimestamp
    ? "duration_elapsed"
    : null;
}

async function finalizeExpiredCampaigns(): Promise<void> {
  const readiness = await getCommunityVotingReadiness();
  if (!readiness.rpcConfigured || !readiness.signerKeyConfigured || !readiness.chainVerified
    || !readiness.contractCodeVerified || !readiness.contractVersionVerified || !readiness.signerMatches
    || readiness.contractPaused || readiness.firstBlock === null || !readiness.deploymentBlockVerified) return;
  const { client, readiness: configuredReadiness } = await requireCommunityVotingConfiguration();
  await indexFinalizedCommunityVotingVotes(db, { client, readiness: configuredReadiness });
  const finalizedBlock = await client.getBlock({ blockTag: "finalized" });
  const campaigns = await db.select({
    campaign: communityVotingCampaigns,
    project: projects,
  }).from(communityVotingCampaigns)
    .innerJoin(projects, eq(communityVotingCampaigns.projectId, projects.id))
    .where(and(
      eq(communityVotingCampaigns.status, "approved"),
      isNull(communityVotingCampaigns.finalizedAt),
    ));

  for (const { campaign, project } of campaigns) {
    const counts = await getCommunityVotingVoteCounts([campaign.id]);
    const { yesVotes, noVotes } = counts.get(campaign.id) ?? { yesVotes: 0, noVotes: 0 };
    const closureReason = getCommunityVotingClosureReason({
      now: new Date(),
      finalizedBlockTimestamp: finalizedBlock.timestamp,
      startsAt: campaign.startsAt,
      endsAt: campaign.endsAt,
      totalVotes: yesVotes + noVotes,
      maxRewardedVotes: campaign.maxRewardedVotes,
    });
    if (!closureReason) continue;
    if (closureReason === "reward_pool_exhausted") {
      const onChain = await readOnChainCampaign(client, configuredReadiness.contractAddress!, campaign.id);
      if (!onChain[0] || onChain[1] || onChain[5] < BigInt(campaign.maxRewardedVotes ?? 0)) continue;
    }
    const finalResult = calculateFinalCommunityVotingResult(yesVotes, noVotes);
    const projectName = project.publishedSnapshot?.name ?? project.name;
    const resultText = finalResult === "approved" ? "APPROVED" : "REJECTED";
    const transactionTime = new Date();
    let finalizedNow = false;

    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${campaign.id}), hashtext('community-voting-finalizer'))`);
      const [finalized] = await tx.update(communityVotingCampaigns)
        .set({
          finalizedAt: transactionTime,
          finalResult,
          closureReason,
          isEnabled: false,
          isPubliclyVisible: true,
          updatedAt: transactionTime,
        })
        .where(and(
          eq(communityVotingCampaigns.id, campaign.id),
          isNull(communityVotingCampaigns.finalizedAt),
        ))
        .returning({ id: communityVotingCampaigns.id });
      if (!finalized) return;
      finalizedNow = true;

      await tx.insert(communityVotingAdminWorkItems).values({
        campaignId: campaign.id,
        projectId: project.id,
        closedAt: transactionTime,
      }).onConflictDoNothing();

      const admins = await tx.select({ clerkUserId: appUsers.clerkUserId }).from(appUsers)
        .where(and(
          inArray(appUsers.role, ["admin", "super_admin"]),
          eq(appUsers.status, "active"),
        ));
      const voterRows = await tx.selectDistinct({ clerkUserId: communityVotingVotes.clerkUserId })
        .from(communityVotingVotes)
        .where(and(
          eq(communityVotingVotes.campaignId, campaign.id),
          sql`${communityVotingVotes.clerkUserId} IS NOT NULL`,
        ));
      const recipients = new Set([
        project.ownerUserId,
        ...admins.map((admin) => admin.clerkUserId),
        ...voterRows.flatMap((voter) => voter.clerkUserId ? [voter.clerkUserId] : []),
      ]);
      await tx.insert(inAppNotifications).values(Array.from(recipients, (clerkUserId) => ({
        clerkUserId,
        subject: `${projectName} voting result: ${resultText}`,
        body: `The 72-hour Community E-Voting campaign has closed. ${yesVotes} YES and ${noVotes} NO votes produced a final result of ${resultText}.`,
        kind: "service" as const,
      })));
      await tx.insert(adminActivity).values({
        actorUserId: null,
        action: "community_voting_finalized",
        targetId: campaign.id,
      });
    });
    if (!finalizedNow) continue;
    try {
      const pushConfig = await readPushSettings(db);
      if (!pushConfig?.enabled || !pushSettingsDto(pushConfig).configured) continue;
      const activeSubscriptions = await db.select({ id: browserPushSubscriptions.id })
        .from(browserPushSubscriptions)
        .where(eq(browserPushSubscriptions.active, true))
        .limit(1);
      if (!activeSubscriptions.length) continue;
      await db.transaction(async (tx) => {
        const [notification] = await tx.insert(browserPushNotifications).values({
          title: `${projectName} voting closed`,
          message: `${yesVotes} YES and ${noVotes} NO votes. Final result: ${resultText}.`,
          destinationUrl: null,
          status: "draft",
        }).returning();
        await enqueuePushNotification(tx, notification, pushConfig.ttlSeconds);
      });
    } catch {
      logger.error("Community voting closed, but its optional browser-push announcement could not be queued.");
    }
  }
}

export function startCommunityVotingFinalizer(): () => void {
  let stopped = false;
  let running = false;
  let timer: NodeJS.Timeout | undefined;
  const schedule = () => {
    if (stopped) return;
    timer = setTimeout(async () => {
      if (!running) {
        running = true;
        try {
          await finalizeExpiredCampaigns();
        } catch {
          logger.error("Community voting finalization iteration failed; the next scheduled run will retry.");
        } finally {
          running = false;
        }
      }
      schedule();
    }, INTERVAL_MS);
    timer.unref();
  };
  void finalizeExpiredCampaigns()
    .catch(() => logger.error("Initial community voting finalization run failed; the next scheduled run will retry."))
    .finally(schedule);
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}

export async function runCommunityVotingFinalizerOnceForTests(): Promise<void> {
  await finalizeExpiredCampaigns();
}
