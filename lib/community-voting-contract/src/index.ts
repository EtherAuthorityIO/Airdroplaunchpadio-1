export const COMMUNITY_VOTING_CHAIN_ID = 97;
export const COMMUNITY_VOTING_NETWORK_NAME = "BNB Smart Chain Testnet";
export const COMMUNITY_VOTING_REWARD_PAYOUTS_SUPPORTED = true;
export const COMMUNITY_VOTING_DURATION_SECONDS = 72 * 60 * 60;

export const communityVotingTokenAbi = [
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

export const communityVotingAbi = [
  {
    type: "constructor",
    stateMutability: "nonpayable",
    inputs: [
      { name: "initialOwner", type: "address" },
      { name: "initialVoteAuthorizer", type: "address" },
    ],
  },
  {
    type: "function",
    name: "owner",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "voteAuthorizer",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "paused",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "contractVersion",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "activateCampaign",
    stateMutability: "nonpayable",
    inputs: [
      { name: "campaignId", type: "bytes32" },
      { name: "maxRewardedVotes", type: "uint32" },
      { name: "rewardToken", type: "address" },
      { name: "fundingOwner", type: "address" },
      { name: "rewardAllocation", type: "uint256" },
      { name: "rewardPerVote", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "closeCampaign",
    stateMutability: "nonpayable",
    inputs: [{ name: "campaignId", type: "bytes32" }],
    outputs: [],
  },
  {
    type: "function",
    name: "closeIfUnderfunded",
    stateMutability: "nonpayable",
    inputs: [{ name: "campaignId", type: "bytes32" }],
    outputs: [],
  },
  {
    type: "function",
    name: "withdrawUnusedReward",
    stateMutability: "nonpayable",
    inputs: [{ name: "campaignId", type: "bytes32" }],
    outputs: [],
  },
  {
    type: "function",
    name: "reservedRewardByToken",
    stateMutability: "view",
    inputs: [{ name: "token", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "setPaused",
    stateMutability: "nonpayable",
    inputs: [{ name: "nextPaused", type: "bool" }],
    outputs: [],
  },
  {
    type: "function",
    name: "recoverUnreservedToken",
    stateMutability: "nonpayable",
    inputs: [
      { name: "tokenAddress", type: "address" },
      { name: "recipient", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "castVote",
    stateMutability: "nonpayable",
    inputs: [
      { name: "campaignId", type: "bytes32" },
      { name: "support", type: "bool" },
      { name: "deadline", type: "uint64" },
      { name: "signature", type: "bytes" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "getCampaign",
    stateMutability: "view",
    inputs: [{ name: "campaignId", type: "bytes32" }],
    outputs: [
      { name: "exists", type: "bool" },
      { name: "enabled", type: "bool" },
      { name: "startsAt", type: "uint64" },
      { name: "endsAt", type: "uint64" },
      { name: "closedAt", type: "uint64" },
      { name: "maxRewardedVotes", type: "uint32" },
      { name: "rewardedVotes", type: "uint32" },
      { name: "yesVotes", type: "uint32" },
      { name: "noVotes", type: "uint32" },
      { name: "closureReason", type: "uint8" },
      { name: "rewardToken", type: "address" },
      { name: "fundingOwner", type: "address" },
      { name: "rewardAllocation", type: "uint256" },
      { name: "rewardPerVote", type: "uint256" },
      { name: "rewardPaid", type: "uint256" },
      { name: "remainingReward", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "hasVoted",
    stateMutability: "view",
    inputs: [
      { name: "campaignId", type: "bytes32" },
      { name: "voter", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "event",
    name: "CampaignConfigured",
    inputs: [
      { name: "campaignId", type: "bytes32", indexed: true },
      { name: "startsAt", type: "uint64", indexed: false },
      { name: "endsAt", type: "uint64", indexed: false },
      { name: "maxRewardedVotes", type: "uint32", indexed: false },
      { name: "enabled", type: "bool", indexed: false },
      { name: "rewardToken", type: "address", indexed: false },
      { name: "fundingOwner", type: "address", indexed: false },
      { name: "rewardAllocation", type: "uint256", indexed: false },
      { name: "rewardPerVote", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "RewardPoolFunded",
    inputs: [
      { name: "campaignId", type: "bytes32", indexed: true },
      { name: "rewardToken", type: "address", indexed: true },
      { name: "fundingOwner", type: "address", indexed: true },
      { name: "amount", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "VoteCast",
    inputs: [
      { name: "campaignId", type: "bytes32", indexed: true },
      { name: "voter", type: "address", indexed: true },
      { name: "support", type: "bool", indexed: false },
      { name: "timestamp", type: "uint64", indexed: false },
    ],
  },
  {
    type: "event",
    name: "VoteRewardPaid",
    inputs: [
      { name: "campaignId", type: "bytes32", indexed: true },
      { name: "voter", type: "address", indexed: true },
      { name: "rewardToken", type: "address", indexed: true },
      { name: "amount", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "CampaignClosed",
    inputs: [
      { name: "campaignId", type: "bytes32", indexed: true },
      { name: "closedAt", type: "uint64", indexed: false },
      { name: "reason", type: "uint8", indexed: false },
      { name: "yesVotes", type: "uint32", indexed: false },
      { name: "noVotes", type: "uint32", indexed: false },
    ],
  },
  {
    type: "event",
    name: "RewardRemainderReturned",
    inputs: [
      { name: "campaignId", type: "bytes32", indexed: true },
      { name: "fundingOwner", type: "address", indexed: true },
      { name: "rewardToken", type: "address", indexed: true },
      { name: "amount", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "PausedChanged",
    inputs: [{ name: "paused", type: "bool", indexed: false }],
  },
] as const;

export type CommunityVotingRecommendation =
  | "pending"
  | "approved"
  | "rejected";

export function communityVotingCampaignIdToBytes32(id: string): `0x${string}` {
  const hex = id.replaceAll("-", "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) {
    throw new Error("Voting campaign ID must be a UUID.");
  }
  return `0x${hex.padEnd(64, "0")}`;
}

export function communityVotingCampaignIdFromBytes32(value: string): string | null {
  const hex = value.toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{64}$/.test(hex) || !/^0{32}$/.test(hex.slice(32))) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function getCommunityVotingRecommendation(input: {
  yesVotes: number;
  noVotes: number;
  isFinalized: boolean;
}): CommunityVotingRecommendation {
  if (!input.isFinalized) return "pending";
  return input.yesVotes > input.noVotes ? "approved" : "rejected";
}
