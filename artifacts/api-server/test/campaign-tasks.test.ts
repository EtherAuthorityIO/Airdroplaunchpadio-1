import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { CampaignTaskCompletion, CampaignTaskConfig } from "@workspace/db";
import {
  buildUserTaskProgress,
  campaignTaskChangesAffectParticipation,
  campaignTaskIdsWithProtectedChanges,
  hasDuplicateCampaignTasks,
  hasDuplicateCampaignTaskIds,
  hasInvalidCampaignTaskLinks,
  multiplyTokenAmount,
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

test("promotion target multiplication keeps exact token precision", () => {
  assert.equal(multiplyTokenAmount("0.300000000000000001", 10000), "3000.00000000000001");
  assert.equal(multiplyTokenAmount("250", 0), "0");
  assert.throws(() => multiplyTokenAmount("1", 1.5), /safe integer/);
});

test("campaign task definitions reject duplicates without invalidating unchanged legacy entries", () => {
  const [existing] = normalizeCampaignTasks([taskInput]);
  assert.equal(hasDuplicateCampaignTasks([taskInput], [existing]), false);
  assert.equal(hasDuplicateCampaignTasks([taskInput, taskInput], [existing]), true);
  assert.equal(hasDuplicateCampaignTasks([taskInput, taskInput], [existing, existing]), false);
});

test("new campaign tasks require a safe HTTP or HTTPS destination while legacy tasks may remain linkless", () => {
  const [legacy] = normalizeCampaignTasks([{ ...taskInput, url: null }]);
  assert.equal(hasInvalidCampaignTaskLinks([{ ...taskInput, id: legacy.id, url: null }], [legacy]), false);
  assert.equal(hasInvalidCampaignTaskLinks([{ ...taskInput, url: null }], []), true);
  assert.equal(hasInvalidCampaignTaskLinks([{ ...taskInput, url: "javascript:alert(1)" }]), true);
  assert.equal(hasInvalidCampaignTaskLinks([taskInput]), false);
});

test("edited campaign tasks keep their existing IDs while untrusted cross-campaign IDs are replaced", () => {
  const [original] = normalizeCampaignTasks([taskInput]);
  assert.match(original.id, /^[0-9a-f-]{36}$/i);

  const [unchanged] = normalizeCampaignTasks([{ ...taskInput, id: original.id }], [original]);
  assert.equal(unchanged.id, original.id);

  const [edited] = normalizeCampaignTasks([{ ...taskInput, id: original.id, url: "https://t.me/changed" }], [original]);
  assert.equal(edited.id, original.id);

  const [untrusted] = normalizeCampaignTasks([{ ...taskInput, id: original.id }], []);
  assert.notEqual(untrusted.id, original.id);

  const [sameWithoutId] = normalizeCampaignTasks([taskInput], [original]);
  assert.equal(sameWithoutId.id, original.id);
});

test("duplicate submitted task IDs cannot duplicate the same completion identity", () => {
  const [original] = normalizeCampaignTasks([taskInput]);
  const result = normalizeCampaignTasks([
    { ...taskInput, id: original.id },
    { ...taskInput, id: original.id },
  ], [original]);
  assert.notEqual(result[0].id, result[1].id);
  assert.equal(hasDuplicateCampaignTaskIds([
    { ...taskInput, id: original.id },
    { ...taskInput, id: original.id },
  ]), true);
  assert.equal(hasDuplicateCampaignTaskIds([
    { ...taskInput, id: original.id },
    taskInput,
  ]), false);
});

test("task edits preserve participation unless they remove a task or change its reward", () => {
  const [original] = normalizeCampaignTasks([taskInput]);
  assert.equal(campaignTaskChangesAffectParticipation([original], [
    { ...taskInput, id: original.id, name: "Join the project channel" },
  ]), false);
  assert.equal(campaignTaskChangesAffectParticipation([original], [
    { ...taskInput, id: original.id, rewardAmount: "0.25" },
  ]), true);
  assert.equal(campaignTaskChangesAffectParticipation([original], []), true);
  assert.equal(campaignTaskChangesAffectParticipation([original], [
    { ...taskInput, id: original.id },
    { ...taskInput, name: "Read campaign rules" },
  ]), false);
  assert.deepEqual(campaignTaskIdsWithProtectedChanges([original], []), [original.id]);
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
  const completion = (userClerkId: string, campaignId: string, taskId: string, verificationStatus: "verified" | "unverified" = "verified"): CampaignTaskCompletion => ({
    id: randomUUID(),
    userClerkId,
    campaignId,
    taskId,
    verificationStatus,
    completedAt: new Date("2030-01-01T00:00:00.000Z"),
  });
  const result = buildUserTaskProgress("campaign-a", "user-a", tasks, [
    completion("user-a", "campaign-a", firstTaskId),
    completion("user-a", "campaign-a", secondTaskId, "unverified"),
    completion("user-b", "campaign-a", secondTaskId, "verified"),
    completion("user-a", "campaign-b", secondTaskId),
  ]);
  assert.deepEqual(result, {
    tasks: [
      { taskId: firstTaskId, completedAt: new Date("2030-01-01T00:00:00.000Z"), actionOpenedAt: null },
      { taskId: secondTaskId, completedAt: null, actionOpenedAt: new Date("2030-01-01T00:00:00.000Z") },
    ],
    completedCount: 1,
    earnedReward: "0.125",
  });
});
