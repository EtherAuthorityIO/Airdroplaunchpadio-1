import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildReferralRewardEntries,
  isPositiveReferralRewardAmount,
  splitReferralRewardAmount,
} from "../src/lib/referral-rewards";

test("referral total is divided into equal five-level shares", () => {
  assert.deepEqual(splitReferralRewardAmount("250"), {
    perLevelAmount: "50",
    roundingRemainder: "0",
  });
  assert.deepEqual(splitReferralRewardAmount("0.000000000000000004"), {
    perLevelAmount: "0",
    roundingRemainder: "0.000000000000000004",
  });
  assert.equal(isPositiveReferralRewardAmount("0.000000000000000001"), true);
  assert.equal(isPositiveReferralRewardAmount("0.000"), false);
  assert.throws(() => splitReferralRewardAmount("-1"), /non-negative/);
  assert.throws(() => splitReferralRewardAmount("1.0000000000000000001"), /18 decimal places/);
});

test("a qualified referral records exactly five levels and preserves missing shares", () => {
  const rows = buildReferralRewardEntries({
    campaignId: "campaign",
    referredUserId: "referred",
    sourceCompletionId: "completion",
    referralRewardAmount: "250",
    tokenSymbol: "ALC",
    referrerIds: ["level-one", "level-two"],
  });

  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map((row) => row.level), [1, 2, 3, 4, 5]);
  assert.deepEqual(rows.map((row) => row.beneficiaryUserId), [
    "level-one", "level-two", null, null, null,
  ]);
  assert.deepEqual(rows.map((row) => row.rewardAmount), ["50", "50", "50", "50", "50"]);
  assert.deepEqual(rows.map((row) => row.status), [
    "accrued", "accrued", "undistributed", "undistributed", "undistributed",
  ]);
  assert.equal(rows.every((row) => row.referredUserId === "referred"), true);
  assert.throws(() => buildReferralRewardEntries({
    campaignId: "campaign",
    referredUserId: "referred",
    sourceCompletionId: "completion",
    referralRewardAmount: "250",
    tokenSymbol: "ALC",
    referrerIds: ["1", "2", "3", "4", "5", "6"],
  }), /no more than five levels/);
});
