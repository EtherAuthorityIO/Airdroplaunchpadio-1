import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { CampaignClaimTaskItem, CampaignTaskCompletion, CampaignTaskConfig } from "@workspace/db";
import {
  buildCampaignClaimSummary,
  CAMPAIGN_CLAIM_MAX_ATTEMPTS,
  summarizeClaimAttempts,
} from "../src/lib/campaign-claims";

function completion(taskId: string, verificationStatus: "verified" | "unverified" = "verified"): CampaignTaskCompletion {
  return {
    id: randomUUID(),
    campaignId: "campaign-a",
    userClerkId: "user-a",
    taskId,
    verificationStatus,
    completedAt: new Date("2030-01-01T00:00:00.000Z"),
  };
}

test("partial claims keep unclaimed completed tasks eligible with exact token sums", () => {
  const tasks: CampaignTaskConfig[] = [
    { id: randomUUID(), type: "telegram_channel", name: "Telegram", instructions: "Join", url: null, rewardAmount: "0.1", required: true },
    { id: randomUUID(), type: "youtube_channel", name: "YouTube", instructions: "Subscribe", url: null, rewardAmount: "0.2", required: false },
    { id: randomUUID(), type: "x", name: "X", instructions: "Follow", url: null, rewardAmount: "3", required: false },
  ];
  const first = completion(tasks[0].id);
  const second = completion(tasks[1].id);
  const third = completion(tasks[2].id);
  const allocation: CampaignClaimTaskItem = {
    id: randomUUID(),
    attemptId: randomUUID(),
    completionId: first.id,
    taskId: first.taskId,
    rewardAmount: "0.1",
    status: "claimed",
    createdAt: new Date("2030-01-02T00:00:00.000Z"),
    updatedAt: new Date("2030-01-02T00:00:00.000Z"),
  };
  const releasedAllocation: CampaignClaimTaskItem = {
    ...allocation,
    id: randomUUID(),
    attemptId: randomUUID(),
    status: "released",
  };

  const result = buildCampaignClaimSummary(tasks, [first, second, third], [releasedAllocation, allocation]);
  assert.equal(result.completedCount, 3);
  assert.equal(result.completedReward, "3.3");
  assert.equal(result.claimedCount, 1);
  assert.equal(result.claimedReward, "0.1");
  assert.equal(result.eligibleCount, 2);
  assert.equal(result.eligibleReward, "3.2");
  assert.equal(result.tasks.find((task) => task.taskId === tasks[0].id)?.status, "claimed");
  assert.equal(result.tasks.find((task) => task.taskId === tasks[1].id)?.status, "available");
  assert.equal(result.tasks.find((task) => task.taskId === tasks[2].id)?.status, "available");
});

test("an opened task link is not completion evidence and earns no claimable reward", () => {
  const task: CampaignTaskConfig = {
    id: randomUUID(),
    type: "telegram_channel",
    name: "Join Telegram",
    instructions: "Join the project channel.",
    url: "https://t.me/example",
    rewardAmount: "12",
    required: true,
  };
  const opened = completion(task.id, "unverified");
  const result = buildCampaignClaimSummary([task], [opened], []);
  assert.equal(result.completedCount, 0);
  assert.equal(result.completedReward, "0");
  assert.equal(result.eligibleCount, 0);
  assert.equal(result.eligibleReward, "0");
  assert.equal(result.tasks[0].status, "unverified");
  assert.equal(result.tasks[0].completedAt, null);
  assert.equal(result.tasks[0].actionOpenedAt?.toISOString(), "2030-01-01T00:00:00.000Z");
});

test("in-flight tasks are reserved and cannot appear as eligible again", () => {
  const task: CampaignTaskConfig = {
    id: randomUUID(),
    type: "other",
    name: "Visit",
    instructions: "Visit the project site",
    url: null,
    rewardAmount: "12.5",
    required: true,
  };
  const record = completion(task.id);
  const allocation: CampaignClaimTaskItem = {
    id: randomUUID(),
    attemptId: randomUUID(),
    completionId: record.id,
    taskId: task.id,
    rewardAmount: task.rewardAmount,
    status: "reserved",
    createdAt: new Date("2030-01-02T00:00:00.000Z"),
    updatedAt: new Date("2030-01-02T00:00:00.000Z"),
  };

  const result = buildCampaignClaimSummary([task], [record], [allocation]);
  assert.equal(result.eligibleCount, 0);
  assert.equal(result.processingReward, "12.5");
  assert.equal(result.tasks[0].status, "processing");
});

test("failed or cancelled attempts release rewards for another eligible attempt", () => {
  const task: CampaignTaskConfig = {
    id: randomUUID(),
    type: "other",
    name: "Visit",
    instructions: "Visit the project site",
    url: null,
    rewardAmount: "4",
    required: false,
  };
  const record = completion(task.id);
  const allocation: CampaignClaimTaskItem = {
    id: randomUUID(),
    attemptId: randomUUID(),
    completionId: record.id,
    taskId: task.id,
    rewardAmount: task.rewardAmount,
    status: "released",
    createdAt: new Date("2030-01-02T00:00:00.000Z"),
    updatedAt: new Date("2030-01-02T00:00:00.000Z"),
  };

  const result = buildCampaignClaimSummary([task], [record], [allocation]);
  assert.equal(result.eligibleCount, 1);
  assert.equal(result.eligibleReward, "4");
  assert.equal(result.claimedCount, 0);
});

test("claim attempt policy permits two attempts and rejects a third", () => {
  assert.equal(CAMPAIGN_CLAIM_MAX_ATTEMPTS, 2);
  assert.deepEqual(summarizeClaimAttempts([]), { maxAttempts: 2, attemptsUsed: 0, attemptsRemaining: 2 });
  assert.deepEqual(summarizeClaimAttempts([1]), { maxAttempts: 2, attemptsUsed: 1, attemptsRemaining: 1 });
  assert.deepEqual(summarizeClaimAttempts([1, 2]), { maxAttempts: 2, attemptsUsed: 2, attemptsRemaining: 0 });
});
