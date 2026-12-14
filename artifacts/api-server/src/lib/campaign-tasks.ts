import { randomUUID } from "node:crypto";
import type { CampaignTaskInput } from "@workspace/api-zod";
import type { CampaignTaskCompletion, CampaignTaskConfig } from "@workspace/db";

export type CampaignTaskSubmission = CampaignTaskInput;

const REWARD_PATTERN = /^\d+(?:\.\d{1,18})?$/;
const TOKEN_SCALE = 10n ** 18n;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function taskMatches(
  submitted: CampaignTaskSubmission,
  previous: CampaignTaskConfig,
): boolean {
  return submitted.type === previous.type
    && submitted.name === previous.name
    && submitted.instructions === previous.instructions
    && (submitted.url ?? null) === previous.url
    && submitted.rewardAmount === previous.rewardAmount
    && submitted.required === previous.required;
}

export function normalizeCampaignTasks(
  submittedTasks: readonly CampaignTaskSubmission[],
  existingTasks: readonly CampaignTaskConfig[] = [],
): CampaignTaskConfig[] {
  const existingById = new Map(existingTasks.map((task) => [task.id, task]));
  const usedIds = new Set<string>();

  return submittedTasks.map((task) => {
    let previous = task.id ? existingById.get(task.id) : undefined;
    if (!previous || usedIds.has(previous.id)) {
      previous = existingTasks.find((candidate) => !usedIds.has(candidate.id) && taskMatches(task, candidate));
    }
    const id = previous ? previous.id : randomUUID();
    usedIds.add(id);
    return {
      id,
      type: task.type,
      name: task.name,
      instructions: task.instructions,
      url: task.url ?? null,
      rewardAmount: task.rewardAmount,
      required: task.required,
    };
  });
}

export function hasDuplicateCampaignTaskIds(tasks: readonly CampaignTaskSubmission[]): boolean {
  const ids = tasks.flatMap((task) => task.id ? [task.id] : []);
  return new Set(ids).size !== ids.length;
}

export function campaignTaskChangesAffectParticipation(
  existingTasks: readonly CampaignTaskConfig[],
  submittedTasks: readonly CampaignTaskSubmission[],
): boolean {
  return campaignTaskIdsWithProtectedChanges(existingTasks, submittedTasks).length > 0;
}

export function campaignTaskIdsWithProtectedChanges(
  existingTasks: readonly CampaignTaskConfig[],
  submittedTasks: readonly CampaignTaskSubmission[],
): string[] {
  const submittedById = new Map(
    submittedTasks.flatMap((task) => task.id ? [[task.id, task] as const] : []),
  );
  return existingTasks.flatMap((task) => {
    const updated = submittedById.get(task.id);
    return !updated || updated.rewardAmount !== task.rewardAmount ? [task.id] : [];
  });
}

function amountToUnits(value: string): bigint {
  if (!REWARD_PATTERN.test(value)) {
    throw new RangeError("Token rewards must be non-negative amounts with at most 18 decimal places.");
  }
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * TOKEN_SCALE + BigInt(fraction.padEnd(18, "0") || "0");
}

function formatTokenUnits(units: bigint): string {
  const whole = units / TOKEN_SCALE;
  const fraction = (units % TOKEN_SCALE).toString().padStart(18, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export function compareTokenAmounts(left: string, right: string): number {
  const a = amountToUnits(left);
  const b = amountToUnits(right);
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sumTokenAmounts(values: readonly string[]): string {
  const total = values.reduce((sum, value) => sum + amountToUnits(value), 0n);
  return formatTokenUnits(total);
}

export function multiplyTokenAmount(value: string, multiplier: number): string {
  if (!Number.isSafeInteger(multiplier) || multiplier < 0) {
    throw new RangeError("Token amount multiplier must be a non-negative safe integer.");
  }
  return formatTokenUnits(amountToUnits(value) * BigInt(multiplier));
}

export function calculateRewardVoteLimit(allocation: string, rewardPerVote: string): number {
  const allocationUnits = amountToUnits(allocation);
  const rewardUnits = amountToUnits(rewardPerVote);
  if (rewardUnits <= 0n || allocationUnits < rewardUnits) {
    throw new RangeError("The E-Voting allocation must cover at least one positive per-vote reward.");
  }
  const maximum = allocationUnits / rewardUnits;
  if (maximum > 2_147_483_647n) {
    throw new RangeError("The E-Voting allocation supports more votes than the contract can count.");
  }
  return Number(maximum);
}

function taskIdentity(task: { type: string; name: string; url?: string | null }): string {
  return [
    task.type.trim().toLocaleLowerCase(),
    task.name.trim().replace(/\s+/g, " ").toLocaleLowerCase(),
    task.url?.trim().replace(/\/+$/, "").toLocaleLowerCase() ?? "",
  ].join("\u0000");
}

export function hasDuplicateCampaignTasks(
  submittedTasks: readonly CampaignTaskSubmission[],
  existingTasks: readonly CampaignTaskConfig[] = [],
): boolean {
  const existingCounts = new Map<string, number>();
  for (const task of existingTasks) {
    const identity = taskIdentity(task);
    existingCounts.set(identity, (existingCounts.get(identity) ?? 0) + 1);
  }

  const submittedCounts = new Map<string, number>();
  for (const task of submittedTasks) {
    const identity = taskIdentity(task);
    const count = (submittedCounts.get(identity) ?? 0) + 1;
    submittedCounts.set(identity, count);
    if (count > Math.max(existingCounts.get(identity) ?? 0, 1)) return true;
  }
  return false;
}

export function hasInvalidCampaignTaskLinks(
  submittedTasks: readonly CampaignTaskSubmission[],
  existingTasks: readonly CampaignTaskConfig[] = [],
): boolean {
  const existingIds = new Set(existingTasks.map((task) => task.id));
  return submittedTasks.some((task) => {
    const value = task.url?.trim();
    if (!value) return !task.id || !existingIds.has(task.id);
    try {
      const parsed = new URL(value);
      return parsed.protocol !== "http:" && parsed.protocol !== "https:";
    } catch {
      return true;
    }
  });
}

export function publishedCampaignTasks(snapshot: Record<string, unknown>): CampaignTaskConfig[] {
  if (!Array.isArray(snapshot.tasks)) {
    throw new Error("Published campaign task data is missing.");
  }
  const tasks = snapshot.tasks as unknown[];
  if (tasks.some((task) => {
    if (!task || typeof task !== "object") return true;
    const candidate = task as Partial<CampaignTaskConfig>;
    return typeof candidate.id !== "string"
      || !UUID_PATTERN.test(candidate.id)
      || typeof candidate.type !== "string"
      || typeof candidate.name !== "string"
      || typeof candidate.instructions !== "string"
      || (candidate.url !== null && typeof candidate.url !== "string")
      || typeof candidate.rewardAmount !== "string"
      || !REWARD_PATTERN.test(candidate.rewardAmount)
      || typeof candidate.required !== "boolean";
  })) {
    throw new Error("Published campaign task data is invalid.");
  }
  return tasks as CampaignTaskConfig[];
}

export function buildUserTaskProgress(
  campaignId: string,
  userClerkId: string,
  tasks: readonly CampaignTaskConfig[],
  completions: readonly CampaignTaskCompletion[],
) {
  const relevantRecords = completions.filter((completion) => completion.campaignId === campaignId && completion.userClerkId === userClerkId);
  const completionByTask = new Map(
    relevantRecords
      .filter((completion) => completion.verificationStatus === "verified")
      .map((completion) => [completion.taskId, completion.completedAt]),
  );
  const actionOpenedByTask = new Map(
    relevantRecords
      .filter((completion) => completion.verificationStatus === "unverified")
      .map((completion) => [completion.taskId, completion.completedAt]),
  );
  const completedTasks = tasks.filter((task) => completionByTask.has(task.id));
  return {
    tasks: tasks.map((task) => ({
      taskId: task.id,
      completedAt: completionByTask.get(task.id) ?? null,
      actionOpenedAt: actionOpenedByTask.get(task.id) ?? null,
    })),
    completedCount: completedTasks.length,
    earnedReward: sumTokenAmounts(completedTasks.map((task) => task.rewardAmount)),
  };
}
