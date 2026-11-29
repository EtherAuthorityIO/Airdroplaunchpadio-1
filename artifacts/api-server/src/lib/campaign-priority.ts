import type { ProjectCampaign } from "@workspace/db";
import { compareTokenAmounts, publishedCampaignTasks, sumTokenAmounts } from "./campaign-tasks";

export type CampaignSortMode = "automatic" | "manual";

function listingDate(campaign: ProjectCampaign): number {
  return (campaign.submittedAt ?? campaign.createdAt).getTime();
}

export function campaignRewardPriority(campaign: ProjectCampaign): string {
  const tasks = campaign.publishedSnapshot
    ? publishedCampaignTasks(campaign.publishedSnapshot)
    : campaign.tasks;
  return sumTokenAmounts([
    ...tasks.map((task) => task.rewardAmount),
    campaign.publishedSnapshot && typeof campaign.publishedSnapshot.referralRewardAmount === "string"
      ? campaign.publishedSnapshot.referralRewardAmount
      : campaign.referralRewardAmount,
  ]);
}

export function prioritizeCampaigns<T extends ProjectCampaign>(
  campaigns: readonly T[],
  mode: CampaignSortMode,
): Array<{ campaign: T; displayOrder: number; rewardPriority: string }> {
  const prioritized = campaigns.map((campaign) => ({
    campaign,
    rewardPriority: campaignRewardPriority(campaign),
  }));
  prioritized.sort((left, right) => {
    if (mode === "manual" && left.campaign.displayOrder !== right.campaign.displayOrder) {
      return left.campaign.displayOrder - right.campaign.displayOrder;
    }
    const byDate = listingDate(left.campaign) - listingDate(right.campaign);
    if (byDate) return byDate;
    return compareTokenAmounts(right.rewardPriority, left.rewardPriority);
  });
  return prioritized.map((item, displayOrder) => ({ ...item, displayOrder }));
}
