import { test } from "node:test";
import assert from "node:assert/strict";
import { UpdateAdminCommunityActivitySettingsBody } from "@workspace/api-zod";
import {
  COMMUNITY_ACTIVITY_MAX_PER_MINUTE,
  countryCodeFromName,
  countryNameFromCode,
  formatCommunityActivity,
  normalizeCountryCode,
  planPopupBatch,
} from "../src/lib/community-activity";

test("country codes normalize to display names and invalid regions are rejected", () => {
  assert.equal(countryNameFromCode("in"), "India");
  assert.equal(countryNameFromCode("KR"), "South Korea");
  assert.equal(countryNameFromCode("??"), null);
  assert.equal(countryNameFromCode("ZZ"), null);
  assert.equal(normalizeCountryCode("in"), "IN");
  assert.equal(normalizeCountryCode("ZZ"), null);
  assert.equal(countryCodeFromName("India"), "IN");
  assert.equal(countryCodeFromName("South Korea"), "KR");
  assert.equal(countryCodeFromName("Unknown"), null);
});

test("community activity messages are privacy-safe and grounded in recorded event types", () => {
  assert.equal(formatCommunityActivity({
    eventType: "user_joined",
    countryName: "Singapore",
    campaignName: null,
    tokenSymbol: null,
    amount: null,
  }), "A participant from Singapore joined Airdrop Launchpad.");
  assert.equal(formatCommunityActivity({
    eventType: "task_completed",
    countryName: "India",
    campaignName: "ALC Launch",
    tokenSymbol: "ALC",
    amount: "200",
  }), "A participant from India completed a campaign task in ALC Launch.");
});

test("popup dispatch skips activity types disabled by Admin", () => {
  assert.deepEqual(planPopupBatch({
    pendingCount: 3,
    pendingEventTypes: ["user_joined", "task_completed", "claim_verified"],
    enabledEventTypes: ["user_joined"],
    publishedInLastMinute: 0,
    notificationsPerMinute: 3,
    minimumIntervalSeconds: 1,
    maxSimultaneousPopups: 3,
  }), { publishCount: 1, skipCount: 2, waitCount: 0, disabledCount: 2 });
});

test("Admin settings contract validates event selections and all popup bounds", () => {
  const valid = {
    publicEnabled: true,
    notificationsPerMinute: 2,
    enabledEventTypes: ["user_joined", "task_completed"],
    popupDurationSeconds: 6,
    minimumIntervalSeconds: 10,
    maxSimultaneousPopups: 2,
  };
  assert.equal(UpdateAdminCommunityActivitySettingsBody.safeParse(valid).success, true);
  assert.equal(UpdateAdminCommunityActivitySettingsBody.safeParse({ ...valid, popupDurationSeconds: 4 }).success, false);
  assert.equal(UpdateAdminCommunityActivitySettingsBody.safeParse({ ...valid, notificationsPerMinute: 4 }).success, false);
  assert.equal(UpdateAdminCommunityActivitySettingsBody.safeParse({ ...valid, enabledEventTypes: ["unknown"] }).success, false);
  assert.equal(UpdateAdminCommunityActivitySettingsBody.safeParse({ ...valid, minimumIntervalSeconds: 0 }).success, false);
  assert.equal(UpdateAdminCommunityActivitySettingsBody.safeParse({ ...valid, minimumIntervalSeconds: 61 }).success, false);
  assert.equal(UpdateAdminCommunityActivitySettingsBody.safeParse({ ...valid, maxSimultaneousPopups: 0 }).success, false);
  assert.equal(UpdateAdminCommunityActivitySettingsBody.safeParse({ ...valid, maxSimultaneousPopups: 4 }).success, false);
});

test("popup dispatch enforces rate, interval, and simultaneous limits", () => {
  assert.equal(COMMUNITY_ACTIVITY_MAX_PER_MINUTE, 3);
  assert.deepEqual(planPopupBatch({
    pendingCount: 5,
    publishedInLastMinute: 0,
    notificationsPerMinute: 2,
    minimumIntervalSeconds: 1,
    maxSimultaneousPopups: 1,
  }), { publishCount: 1, skipCount: 3, waitCount: 1, disabledCount: 0 });

  assert.deepEqual(planPopupBatch({
    pendingCount: 3,
    publishedInLastMinute: 1,
    notificationsPerMinute: 3,
    lastPublishedAt: new Date("2026-01-01T00:00:10.000Z"),
    now: new Date("2026-01-01T00:00:15.000Z"),
    minimumIntervalSeconds: 20,
    maxSimultaneousPopups: 2,
    activePopupCount: 1,
  }), { publishCount: 0, skipCount: 1, waitCount: 2, disabledCount: 0 });

  assert.deepEqual(planPopupBatch({
    pendingCount: 2,
    publishedInLastMinute: 3,
    notificationsPerMinute: 3,
    minimumIntervalSeconds: 1,
  }), { publishCount: 0, skipCount: 2, waitCount: 0, disabledCount: 0 });

  assert.deepEqual(planPopupBatch({
    pendingCount: 3,
    pendingEventTypes: ["task_completed", "claim_verified", "user_joined"],
    enabledEventTypes: ["user_joined"],
    publishedInLastMinute: 3,
    notificationsPerMinute: 3,
    minimumIntervalSeconds: 1,
  }), { publishCount: 0, skipCount: 3, waitCount: 0, disabledCount: 2 });

  assert.deepEqual(planPopupBatch({
    pendingCount: 2,
    publishedInLastMinute: 0,
    notificationsPerMinute: 99,
    minimumIntervalSeconds: 1,
    maxSimultaneousPopups: 99,
  }), { publishCount: 1, skipCount: 0, waitCount: 1, disabledCount: 0 });
});
