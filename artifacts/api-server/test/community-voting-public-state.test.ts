import { test } from "node:test";
import assert from "node:assert/strict";
import type { CommunityVotingCampaign } from "@workspace/db";
import { isCommunityVotingCampaignOpenOnChain, readOnChainCampaign } from "../src/lib/community-voting-chain";

const startsAt = new Date(2_000_000);
const endsAt = new Date(5_600_000);
const tokenAddress = "0x1111111111111111111111111111111111111111";
const fundingWallet = "0x2222222222222222222222222222222222222222";

const campaign = {
  startsAt,
  endsAt,
  maxRewardedVotes: 10,
  rewardTokenAddress: tokenAddress,
  rewardFundingWallet: fundingWallet,
  rewardAllocationRaw: "100000",
  rewardPerVoteRaw: "10000",
} as CommunityVotingCampaign;

const state = (): Awaited<ReturnType<typeof readOnChainCampaign>> => [
  true,
  true,
  2_000n,
  5_600n,
  0n,
  10,
  2,
  1,
  1,
  0,
  tokenAddress,
  fundingWallet,
  100_000n,
  10_000n,
  20_000n,
  80_000n,
];

test("public E-Voting state requires a live, enabled, correctly funded on-chain ballot", () => {
  assert.equal(isCommunityVotingCampaignOpenOnChain(campaign, state(), new Date(3_000_000)), true);
});

test("closed, exhausted, underfunded, mismatched, and out-of-window ballots are not open", () => {
  const closed = state();
  closed[4] = 3_000n;
  assert.equal(isCommunityVotingCampaignOpenOnChain(campaign, closed, new Date(3_000_000)), false);

  const exhausted = state();
  exhausted[6] = 10;
  assert.equal(isCommunityVotingCampaignOpenOnChain(campaign, exhausted, new Date(3_000_000)), false);

  const underfunded = state();
  underfunded[15] = 9_999n;
  assert.equal(isCommunityVotingCampaignOpenOnChain(campaign, underfunded, new Date(3_000_000)), false);

  const mismatched = state();
  mismatched[10] = "0x3333333333333333333333333333333333333333";
  assert.equal(isCommunityVotingCampaignOpenOnChain(campaign, mismatched, new Date(3_000_000)), false);

  assert.equal(isCommunityVotingCampaignOpenOnChain(campaign, state(), new Date(startsAt.getTime() - 1_000)), false);
  assert.equal(isCommunityVotingCampaignOpenOnChain(campaign, state(), endsAt), false);
});
