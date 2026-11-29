import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COMMUNITY_ACTIVITY_MAX_PER_MINUTE,
  COMMUNITY_ACTIVITY_POPUP_SECONDS,
  countryNameFromCode,
  formatCommunityActivity,
  planPopupBatch,
} from "../src/lib/community-activity";

test("country codes normalize to display names and invalid regions are rejected", () => {
  assert.equal(countryNameFromCode("in"), "India");
  assert.equal(countryNameFromCode("KR"), "South Korea");
  assert.equal(countryNameFromCode("??"), null);
  assert.equal(countryNameFromCode("ZZ"), null);
});

test("community activity messages are privacy-safe and grounded in recorded event types", () => {
  assert.equal(formatCommunityActivity({
    eventType: "user_joined",
    countryName: "Singapore",
    campaignName: null,
    tokenSymbol: null,
    amount: null,
  }), "Someone joined from Singapore.");
  assert.equal(formatCommunityActivity({
    eventType: "task_completed",
    countryName: "India",
    campaignName: "ALC Launch",
    tokenSymbol: "ALC",
    amount: "200",
  }), "Someone from India completed a campaign task in ALC Launch.");
  assert.equal(COMMUNITY_ACTIVITY_POPUP_SECONDS, 5);
});

test("popup dispatch enforces one to three events per rolling minute and skips excess", () => {
  assert.equal(COMMUNITY_ACTIVITY_MAX_PER_MINUTE, 3);
  assert.deepEqual(planPopupBatch({
    pendingCount: 4,
    publishedInLastMinute: 0,
    notificationsPerMinute: 2,
  }), { publishCount: 2, skipCount: 2 });
  assert.deepEqual(planPopupBatch({
    pendingCount: 2,
    publishedInLastMinute: 2,
    notificationsPerMinute: 2,
  }), { publishCount: 0, skipCount: 2 });
  assert.deepEqual(planPopupBatch({
    pendingCount: 5,
    publishedInLastMinute: 0,
    notificationsPerMinute: 99,
  }), { publishCount: 3, skipCount: 2 });
});
