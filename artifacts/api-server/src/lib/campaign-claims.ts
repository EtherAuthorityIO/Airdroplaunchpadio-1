import type { CampaignTaskCompletion, CampaignTaskConfig, CampaignClaimTaskItem } from "@workspace/db";
import { sumTokenAmounts } from "./campaign-tasks";

export const CAMPAIGN_CLAIM_MAX_ATTEMPTS = 2;

export type CampaignClaimTaskStatus = "incomplete" | "unverified" | "available" | "processing" | "claimed";

export type CampaignClaimTaskSummary = {
  taskId: string;
  taskName: string;
  rewardAmount: string;
  completedAt: Date | null;
  actionOpenedAt: Date | null;
  status: CampaignClaimTaskStatus;
};

export type CampaignClaimSummary = {
  tasks: CampaignClaimTaskSummary[];
  completedCount: number;
  completedReward: string;
  eligibleCount: number;
  eligibleReward: string;
  processingReward: string;
  claimedCount: number;
  claimedReward: string;
};

export function buildCampaignClaimSummary(
  tasks: readonly CampaignTaskConfig[],
  completions: readonly CampaignTaskCompletion[],
  allocations: readonly CampaignClaimTaskItem[],
): CampaignClaimSummary {
  const completionByTaskId = new Map(
    completions.filter((completion) => completion.verificationStatus === "verified").map((completion) => [completion.taskId, completion]),
  );
  const actionByTaskId = new Map(
    completions.filter((completion) => completion.verificationStatus === "unverified").map((completion) => [completion.taskId, completion]),
  );
  const allocationByCompletionId = new Map<string, CampaignClaimTaskItem>();
  for (const allocation of allocations) {
    const previous = allocationByCompletionId.get(allocation.completionId);
    if (
      !previous
      || allocation.status === "claimed"
      || (allocation.status === "reserved" && previous.status !== "claimed")
    ) {
      allocationByCompletionId.set(allocation.completionId, allocation);
    }
  }

  const taskSummaries = tasks.map((task): CampaignClaimTaskSummary => {
    const completion = completionByTaskId.get(task.id);
    if (!completion) {
      const action = actionByTaskId.get(task.id);
      return {
        taskId: task.id,
        taskName: task.name,
        rewardAmount: task.rewardAmount,
        completedAt: null,
        actionOpenedAt: action?.completedAt ?? null,
        status: action ? "unverified" : "incomplete",
      };
    }
    const allocation = allocationByCompletionId.get(completion.id);
    const status = allocation?.status === "claimed"
      ? "claimed"
      : allocation?.status === "reserved"
        ? "processing"
        : "available";
    return {
      taskId: task.id,
      taskName: task.name,
      rewardAmount: task.rewardAmount,
      completedAt: completion.completedAt,
      actionOpenedAt: actionByTaskId.get(task.id)?.completedAt ?? null,
      status,
    };
  });

  const byStatus = (status: CampaignClaimTaskStatus) => taskSummaries.filter((task) => task.status === status);
  const completed = taskSummaries.filter((task) => task.status !== "incomplete" && task.status !== "unverified");
  const eligible = byStatus("available");
  const processing = byStatus("processing");
  const claimed = byStatus("claimed");

  return {
    tasks: taskSummaries,
    completedCount: completed.length,
    completedReward: sumTokenAmounts(completed.map((task) => task.rewardAmount)),
    eligibleCount: eligible.length,
    eligibleReward: sumTokenAmounts(eligible.map((task) => task.rewardAmount)),
    processingReward: sumTokenAmounts(processing.map((task) => task.rewardAmount)),
    claimedCount: claimed.length,
    claimedReward: sumTokenAmounts(claimed.map((task) => task.rewardAmount)),
  };
}

export function summarizeClaimAttempts(attemptNumbers: readonly number[]) {
  const used = new Set(attemptNumbers).size;
  return {
    maxAttempts: CAMPAIGN_CLAIM_MAX_ATTEMPTS,
    attemptsUsed: Math.min(used, CAMPAIGN_CLAIM_MAX_ATTEMPTS),
    attemptsRemaining: Math.max(0, CAMPAIGN_CLAIM_MAX_ATTEMPTS - used),
  };
}
