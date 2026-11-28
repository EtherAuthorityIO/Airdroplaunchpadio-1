import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { CampaignTaskCompletion, CampaignTaskConfig } from "@workspace/db";
import {
  buildUserTaskProgress,
  normalizeCampaignTasks,
  publishedCampaignTasks,
  sumTokenAmounts,
} from "../src/lib/campaign-tasks";

const taskInput = {
  type: "telegram_channel",
  name: "Join Telegram",
  instructions: "Join the official channel.",
  url: "https://t.me/example",
  rewardAmount: "0.125",
  required: true,
};

test("task reward sums keep exact 18-decimal precision and large whole values", () => {
  assert.equal(sumTokenAmounts(["0.1", "0.2", "0.000000000000000001"]), "0.300000000000000001");
  assert.equal(sumTokenAmounts(["999999999999999999999999", "1.000000000000000000"]), "1000000000000000000000000");
  assert.equal(sumTokenAmounts([]), "0");
  assert.throws(() => sumTokenAmounts(["-1"]), /non-negative/);
  assert.throws(() => sumTokenAmounts(["1.0000000000000000001"]), /18 decimal places/);
});

test("unchanged campaign tasks keep their IDs while edits and cross-campaign IDs get new IDs", () => {
  const [original] = normalizeCampaignTasks([taskInput]);
  assert.match(original.id, /^[0-9a-f-]{36}$/i);

  const [unchanged] = normalizeCampaignTasks([{ ...taskInput, id: original.id }], [original]);
  assert.equal(unchanged.id, original.id);

  const [edited] = normalizeCampaignTasks([{ ...taskInput, id: original.id, url: "https://t.me/changed" }], [original]);
  assert.notEqual(edited.id, original.id);

  const [untrusted] = normalizeCampaignTasks([{ ...taskInput, id: original.id }], []);
  assert.notEqual(untrusted.id, original.id);
});

test("duplicate submitted task IDs cannot duplicate the same completion identity", () => {
  const [original] = normalizeCampaignTasks([taskInput]);
  const result = normalizeCampaignTasks([
    { ...taskInput, id: original.id },
    { ...taskInput, id: original.id },
  ], [original]);
  assert.notEqual(result[0].id, result[1].id);
});

test("published task snapshots require stable UUIDs and valid reward amounts", () => {
  const [task] = normalizeCampaignTasks([taskInput]);
  assert.deepEqual(publishedCampaignTasks({ tasks: [task] }), [task]);
  assert.throws(() => publishedCampaignTasks({ tasks: [{ ...task, id: undefined }] }), /invalid/);
  assert.throws(() => publishedCampaignTasks({ tasks: [{ ...task, rewardAmount: "NaN" }] }), /invalid/);
});

test("task progress excludes completions from another user or campaign", () => {
  const firstTaskId = randomUUID();
  const secondTaskId = randomUUID();
  const tasks: CampaignTaskConfig[] = [
    { ...taskInput, id: firstTaskId },
    { ...taskInput, id: secondTaskId, name: "Watch video", rewardAmount: "7.5" },
  ];
  const completion = (userClerkId: string, campaignId: string, taskId: string): CampaignTaskCompletion => ({
    id: randomUUID(),
    userClerkId,
    campaignId,
    taskId,
    completedAt: new Date("2030-01-01T00:00:00.000Z"),
  });
  const result = buildUserTaskProgress("campaign-a", "user-a", tasks, [
    completion("user-a", "campaign-a", firstTaskId),
    completion("user-b", "campaign-a", secondTaskId),
    completion("user-a", "campaign-b", secondTaskId),
  ]);
  assert.deepEqual(result, {
    tasks: [
      { taskId: firstTaskId, completedAt: new Date("2030-01-01T00:00:00.000Z") },
      { taskId: secondTaskId, completedAt: null },
    ],
    completedCount: 1,
    earnedReward: "0.125",
  });
});
