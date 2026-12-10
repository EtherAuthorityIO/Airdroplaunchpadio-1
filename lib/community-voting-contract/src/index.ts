export const COMMUNITY_VOTING_CHAIN_ID = 97;
export const COMMUNITY_VOTING_NETWORK_NAME = "BNB Smart Chain Testnet";

export const communityVotingAbi = [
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
    name: "configureCampaign",
    stateMutability: "nonpayable",
    inputs: [
      { name: "campaignId", type: "bytes32" },
      { name: "startsAt", type: "uint64" },
      { name: "endsAt", type: "uint64" },
      { name: "minimumParticipation", type: "uint32" },
      { name: "positiveVoteTarget", type: "uint32" },
      { name: "enabled", type: "bool" },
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
      { name: "minimumParticipation", type: "uint32" },
      { name: "positiveVoteTarget", type: "uint32" },
      { name: "yesVotes", type: "uint32" },
      { name: "noVotes", type: "uint32" },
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
      { name: "minimumParticipation", type: "uint32", indexed: false },
      { name: "positiveVoteTarget", type: "uint32", indexed: false },
      { name: "enabled", type: "bool", indexed: false },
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
] as const;

export type CommunityVotingRecommendation =
  | "not_ready"
  | "minimum_not_met"
  | "target_not_met"
  | "negative_majority"
  | "admin_review_recommended";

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
  minimumParticipation: number | null;
  positiveVoteTarget: number;
}): CommunityVotingRecommendation {
  if (input.minimumParticipation === null || input.minimumParticipation < 1 || input.positiveVoteTarget < 1) {
    return "not_ready";
  }
  if (input.yesVotes + input.noVotes < input.minimumParticipation) return "minimum_not_met";
  if (input.yesVotes < input.positiveVoteTarget) return "target_not_met";
  if (input.yesVotes <= input.noVotes) return "negative_majority";
  return "admin_review_recommended";
}
