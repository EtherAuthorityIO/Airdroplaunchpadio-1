import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  adminActivity,
  appUsers,
  communityVotingCampaigns,
  communityVotingVotes,
  db,
  inAppNotifications,
  projects,
} from "@workspace/db";
import { getCommunityVotingVoteCounts, indexFinalizedCommunityVotingVotes } from "./community-voting-data";
import { getCommunityVotingReadiness, requireCommunityVotingConfiguration } from "./community-voting-chain";
import { logger } from "./logger";

const INTERVAL_MS = 15_000;

export function calculateFinalCommunityVotingResult(yesVotes: number, noVotes: number): "approved" | "rejected" {
  return yesVotes > noVotes ? "approved" : "rejected";
}

async function finalizeExpiredCampaigns(): Promise<void> {
  const readiness = await getCommunityVotingReadiness();
  if (!readiness.rpcConfigured || !readiness.signerKeyConfigured || !readiness.chainVerified
    || !readiness.contractCodeVerified || !readiness.contractVersionVerified || !readiness.signerMatches
    || readiness.contractPaused || readiness.firstBlock === null || !readiness.deploymentBlockVerified) return;
  const { client, readiness: configuredReadiness } = await requireCommunityVotingConfiguration();
  await indexFinalizedCommunityVotingVotes(db, { client, readiness: configuredReadiness });
  const finalizedBlock = await client.getBlock({ blockTag: "finalized" });
  const now = new Date();
  const campaigns = await db.select({
    campaign: communityVotingCampaigns,
    project: projects,
  }).from(communityVotingCampaigns)
    .innerJoin(projects, eq(communityVotingCampaigns.projectId, projects.id))
    .where(and(
      eq(communityVotingCampaigns.status, "approved"),
      isNull(communityVotingCampaigns.finalizedAt),
      sql`${communityVotingCampaigns.endsAt} IS NOT NULL AND ${communityVotingCampaigns.endsAt} <= ${now}`,
    ));

  for (const { campaign, project } of campaigns) {
    if (!campaign.endsAt || BigInt(Math.floor(campaign.endsAt.getTime() / 1_000)) > finalizedBlock.timestamp) continue;
    const counts = await getCommunityVotingVoteCounts([campaign.id]);
    const { yesVotes, noVotes } = counts.get(campaign.id) ?? { yesVotes: 0, noVotes: 0 };
    const finalResult = calculateFinalCommunityVotingResult(yesVotes, noVotes);
    const transactionTime = new Date();

    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${campaign.id}), hashtext('community-voting-finalizer'))`);
      const [finalized] = await tx.update(communityVotingCampaigns)
        .set({
          finalizedAt: transactionTime,
          finalResult,
          isPubliclyVisible: true,
          updatedAt: transactionTime,
        })
        .where(and(
          eq(communityVotingCampaigns.id, campaign.id),
          isNull(communityVotingCampaigns.finalizedAt),
        ))
        .returning({ id: communityVotingCampaigns.id });
      if (!finalized) return;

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
      const projectName = project.publishedSnapshot?.name ?? project.name;
      const resultText = finalResult === "approved" ? "APPROVED" : "REJECTED";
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
