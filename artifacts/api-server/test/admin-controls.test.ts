import { test } from "node:test";
import assert from "node:assert/strict";
import type { ProjectCampaign } from "@workspace/db";
import { prioritizeCampaigns } from "../src/lib/campaign-priority";
import {
  filterValidFooterSocialLinks,
  isValidFooterEmail,
  isValidFooterSocialUrl,
  isValidTelegramSupportUrl,
} from "../src/lib/footer-settings";
import { canAccessSupportConversation, isSupportAdministrator } from "../src/lib/support-access";

function campaign(id: string, submittedAt: string, reward: string, displayOrder: number): ProjectCampaign {
  return {
    id,
    submittedAt: new Date(submittedAt),
    createdAt: new Date(submittedAt),
    displayOrder,
    referralRewardAmount: "0",
    tasks: [{
      id: "d1df2ac7-35df-4338-8615-3aaaf1c4b9e2",
      type: "other",
      name: "Follow",
      instructions: "Follow the project account.",
      url: null,
      rewardAmount: reward,
      required: true,
    }],
    publishedSnapshot: null,
  } as unknown as ProjectCampaign;
}

test("automatic campaign ordering prioritizes earlier listings, then higher rewards", () => {
  const campaigns = [
    campaign("later", "2026-03-01T00:00:00.000Z", "999", 0),
    campaign("earlier-low", "2026-01-01T00:00:00.000Z", "10", 2),
    campaign("earlier-high", "2026-01-01T00:00:00.000Z", "250.5", 1),
  ];
  const ranked = prioritizeCampaigns(campaigns, "automatic");
  assert.deepEqual(ranked.map((item) => item.campaign.id), ["earlier-high", "earlier-low", "later"]);
  assert.deepEqual(ranked.map((item) => item.displayOrder), [0, 1, 2]);
});

test("manual campaign ordering uses the saved order while preserving stable ties", () => {
  const campaigns = [
    campaign("third", "2026-01-01T00:00:00.000Z", "10", 2),
    campaign("first", "2026-03-01T00:00:00.000Z", "1", 0),
    campaign("second", "2026-02-01T00:00:00.000Z", "10", 1),
  ];
  assert.deepEqual(
    prioritizeCampaigns(campaigns, "manual").map((item) => item.campaign.id),
    ["first", "second", "third"],
  );
});

test("footer exposes only secure URLs on the configured platform's official domains", () => {
  assert.equal(isValidFooterSocialUrl("telegram", "https://t.me/airdroplaunchpad"), true);
  assert.equal(isValidFooterSocialUrl("x", "https://twitter.com/airdroplaunchpad"), true);
  assert.equal(isValidFooterSocialUrl("instagram", "http://instagram.com/airdroplaunchpad"), false);
  assert.equal(isValidFooterSocialUrl("facebook", "https://facebook.com.evil.example"), false);
  assert.equal(isValidFooterSocialUrl("youtube", "https://user:pass@youtube.com/@airdroplaunchpad"), false);
  assert.equal(isValidTelegramSupportUrl("https://telegram.me/airdroplaunchpad_help"), true);
  assert.equal(isValidTelegramSupportUrl("https://example.com/airdroplaunchpad"), false);
  assert.equal(isValidFooterEmail("support@airdroplaunchpad.example"), true);
  assert.equal(isValidFooterEmail("invalid-email"), false);
  assert.deepEqual(filterValidFooterSocialLinks([
    { platform: "telegram", url: "https://t.me/airdroplaunchpad" },
    { platform: "telegram", url: "https://t.me/duplicate" },
    { platform: "x", url: "http://x.com/airdroplaunchpad" },
    { platform: "instagram", url: "https://instagram.com/airdroplaunchpad" },
  ]).map(({ platform }) => platform), ["telegram", "instagram"]);
});

test("support conversation history is owner-only except for Admin roles", () => {
  assert.equal(canAccessSupportConversation("member-1", "user", "member-1"), true);
  assert.equal(canAccessSupportConversation("member-2", "project_owner", "member-1"), false);
  assert.equal(canAccessSupportConversation("admin-1", "admin", "member-1"), true);
  assert.equal(canAccessSupportConversation("root-1", "super_admin", "member-1"), true);
  assert.equal(isSupportAdministrator("project_owner"), false);
});
