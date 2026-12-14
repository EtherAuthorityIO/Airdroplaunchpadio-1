import {
  createPublicClient,
  decodeFunctionData,
  getAddress,
  http,
  isAddress,
  parseEventLogs,
  recoverMessageAddress,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import {
  COMMUNITY_VOTING_DURATION_SECONDS,
  COMMUNITY_VOTING_CHAIN_ID,
  COMMUNITY_VOTING_NETWORK_NAME,
  COMMUNITY_VOTING_REWARD_PAYOUTS_SUPPORTED,
  communityVotingAbi,
  communityVotingCampaignIdToBytes32,
} from "@workspace/community-voting-contract";
import { communityVotingSettings, db, type CommunityVotingCampaign } from "@workspace/db";
import { eq } from "drizzle-orm";
import { HttpError } from "../middlewares/errors";

export type CommunityVotingReadiness = {
  chainId: 97;
  networkName: string;
  contractAddress: string | null;
  authorizerAddress: string | null;
  firstBlock: number | null;
  lastIndexedBlock: number;
  rpcConfigured: boolean;
  signerKeyConfigured: boolean;
  chainVerified: boolean;
  contractCodeVerified: boolean;
  contractVersion: number | null;
  contractVersionVerified: boolean;
  signerMatches: boolean;
  contractPaused: boolean;
  deploymentBlockVerified: boolean;
  isEnabled: boolean;
  ready: boolean;
  blockReason: string | null;
};

const SETTINGS_ID = "primary";
const VOTE_PERMIT_LIFETIME_SECONDS = 10 * 60;

export async function ensureCommunityVotingSettings(database: typeof db = db) {
  const [existing] = await database.select().from(communityVotingSettings)
    .where(eq(communityVotingSettings.id, SETTINGS_ID))
    .limit(1);
  if (existing) return existing;

  await database.insert(communityVotingSettings)
    .values({ id: SETTINGS_ID })
    .onConflictDoNothing();
  const [created] = await database.select().from(communityVotingSettings)
    .where(eq(communityVotingSettings.id, SETTINGS_ID))
    .limit(1);
  if (!created) throw new HttpError(503, "COMMUNITY_VOTING_SETTINGS_UNAVAILABLE", "Voting settings could not be loaded.");
  return created;
}

function authorizerAccount() {
  const privateKey = process.env.EVOTING_AUTHORIZER_PRIVATE_KEY;
  if (!privateKey || !/^0x[0-9a-fA-F]{64}$/.test(privateKey)) return null;
  try {
    return privateKeyToAccount(privateKey as Hex);
  } catch {
    return null;
  }
}

function createTestnetClient(): PublicClient {
  const rpcUrl = process.env.BSC_TESTNET_RPC_URL;
  if (!rpcUrl) {
    throw new HttpError(503, "COMMUNITY_VOTING_RPC_NOT_CONFIGURED", "The BNB Smart Chain Testnet RPC is not configured.");
  }
  try {
    return createPublicClient({
      chain: bscTestnet,
      transport: http(rpcUrl, { timeout: 12_000, retryCount: 1 }),
    });
  } catch {
    throw new HttpError(503, "COMMUNITY_VOTING_RPC_INVALID", "The configured BNB Smart Chain Testnet RPC is invalid.");
  }
}

export function requireTestnetClient(): PublicClient {
  return createTestnetClient();
}

function formatAddress(value: string | null | undefined): Address | null {
  if (!value || !isAddress(value)) return null;
  return getAddress(value);
}

export async function getCommunityVotingReadiness(
  database: typeof db = db,
): Promise<CommunityVotingReadiness> {
  const settings = await ensureCommunityVotingSettings(database);
  const contractAddress = formatAddress(settings.contractAddress);
  const configuredAuthorizerAddress = formatAddress(settings.authorizerAddress);
  const account = authorizerAccount();
  const rpcConfigured = Boolean(process.env.BSC_TESTNET_RPC_URL);
  let chainVerified = false;
  let contractCodeVerified = false;
  let contractVersion: number | null = null;
  let contractVersionVerified = false;
  let signerMatches = false;
  let contractPaused = false;
  let deploymentBlockVerified = false;
  let rpcFailure = false;

  if (rpcConfigured && contractAddress) {
    try {
      const client = createTestnetClient();
      const chainId = await client.getChainId();
      chainVerified = chainId === COMMUNITY_VOTING_CHAIN_ID;
      if (chainVerified) {
        const bytecode = await client.getBytecode({ address: contractAddress });
        contractCodeVerified = Boolean(bytecode && bytecode !== "0x");
        if (contractCodeVerified && account && configuredAuthorizerAddress) {
          const deployedVersion = await client.readContract({
            address: contractAddress,
            abi: communityVotingAbi,
            functionName: "contractVersion",
          });
          contractVersion = Number(deployedVersion);
          contractVersionVerified = contractVersion === 3;
          const deployedAuthorizer = await client.readContract({
            address: contractAddress,
            abi: communityVotingAbi,
            functionName: "voteAuthorizer",
          });
          signerMatches = deployedAuthorizer.toLowerCase() === configuredAuthorizerAddress.toLowerCase()
            && account.address.toLowerCase() === configuredAuthorizerAddress.toLowerCase();
        }
        if (contractCodeVerified) {
          contractPaused = await client.readContract({
            address: contractAddress,
            abi: communityVotingAbi,
            functionName: "paused",
          });
          if (settings.firstBlock !== null) {
            const finalizedBlock = await client.getBlock({ blockTag: "finalized" });
            deploymentBlockVerified = settings.firstBlock <= Number(finalizedBlock.number);
          }
        }
      }
    } catch {
      rpcFailure = true;
    }
  }

  let blockReason: string | null = null;
  if (!rpcConfigured) blockReason = "Add BSC_TESTNET_RPC_URL in Replit Secrets.";
  else if (!account) blockReason = "Add a valid EVOTING_AUTHORIZER_PRIVATE_KEY in Replit Secrets.";
  else if (!contractAddress) blockReason = "Set the deployed BNB Smart Chain Testnet voting contract address.";
  else if (!configuredAuthorizerAddress) blockReason = "Set the expected on-chain vote authorizer address.";
  else if (rpcFailure) blockReason = "The Testnet RPC could not verify the configured contract.";
  else if (!chainVerified) blockReason = "The configured RPC is not BNB Smart Chain Testnet (chain ID 97).";
  else if (!contractCodeVerified) blockReason = "No voting contract bytecode exists at the configured address.";
  else if (!contractVersionVerified) blockReason = "The deployed voting contract does not implement the version 3 escrow, exact payout, and 72-hour closure rules.";
  else if (!signerMatches) blockReason = "The deployed vote authorizer does not match the configured signing key.";
  else if (contractPaused) blockReason = "The deployed Testnet voting contract is paused.";
  else if (settings.firstBlock === null) blockReason = "Set the contract deployment block before enabling voting.";
  else if (!deploymentBlockVerified) blockReason = "The configured contract deployment block is ahead of the finalized Testnet chain.";
  else if (!settings.isEnabled) blockReason = "Admin has not enabled the Testnet voting integration.";

  const configured = rpcConfigured
    && Boolean(account)
    && Boolean(contractAddress)
    && Boolean(configuredAuthorizerAddress)
    && chainVerified
    && contractCodeVerified
    && contractVersionVerified
    && signerMatches
    && settings.firstBlock !== null
    && deploymentBlockVerified
    && !contractPaused;
  return {
    chainId: COMMUNITY_VOTING_CHAIN_ID,
    networkName: COMMUNITY_VOTING_NETWORK_NAME,
    contractAddress,
    authorizerAddress: configuredAuthorizerAddress ?? account?.address ?? null,
    firstBlock: settings.firstBlock,
    lastIndexedBlock: settings.lastIndexedBlock,
    rpcConfigured,
    signerKeyConfigured: Boolean(account),
    chainVerified,
    contractCodeVerified,
    contractVersion,
    contractVersionVerified,
    signerMatches,
    contractPaused,
    deploymentBlockVerified,
    isEnabled: settings.isEnabled,
    ready: configured && settings.isEnabled && !rpcFailure,
    blockReason,
  };
}

export async function requireCommunityVotingConfiguration(database: typeof db = db): Promise<{
  client: PublicClient;
  settings: Awaited<ReturnType<typeof ensureCommunityVotingSettings>>;
  readiness: CommunityVotingReadiness;
}> {
  const readiness = await getCommunityVotingReadiness(database);
  if (!readiness.rpcConfigured || !readiness.signerKeyConfigured || !readiness.chainVerified
    || !readiness.contractCodeVerified || !readiness.contractVersionVerified
    || !readiness.signerMatches || readiness.firstBlock === null
    || !readiness.deploymentBlockVerified) {
    throw new HttpError(503, "COMMUNITY_VOTING_NOT_CONFIGURED", readiness.blockReason ?? "Testnet voting is not configured.");
  }
  return {
    client: createTestnetClient(),
    settings: await ensureCommunityVotingSettings(database),
    readiness,
  };
}

export async function requireCommunityVotingReady(database: typeof db = db) {
  const configured = await requireCommunityVotingConfiguration(database);
  if (!configured.readiness.ready) {
    throw new HttpError(503, "COMMUNITY_VOTING_NOT_READY", configured.readiness.blockReason ?? "Testnet voting is disabled.");
  }
  return configured;
}

export async function verifyCommunityVotingWalletSignature(input: {
  address: string;
  message: string;
  signature: string;
}): Promise<boolean> {
  try {
    const recovered = await recoverMessageAddress({ message: input.message, signature: input.signature as Hex });
    return recovered.toLowerCase() === input.address.toLowerCase();
  } catch {
    return false;
  }
}

export async function signCommunityVotingPermit(input: {
  campaignId: string;
  walletAddress: string;
  choice: "yes" | "no";
  contractAddress: string;
}): Promise<{ deadline: string; signature: string }> {
  const account = authorizerAccount();
  if (!account) {
    throw new HttpError(503, "COMMUNITY_VOTING_SIGNER_NOT_CONFIGURED", "The Testnet vote authorizer is not configured.");
  }
  const deadline = BigInt(Math.floor(Date.now() / 1000) + VOTE_PERMIT_LIFETIME_SECONDS);
  const signature = await account.signTypedData({
    domain: {
      name: "AirdropLaunchpadCommunityVoting",
      version: "1",
      chainId: COMMUNITY_VOTING_CHAIN_ID,
      verifyingContract: getAddress(input.contractAddress),
    },
    types: {
      VotePermit: [
        { name: "campaignId", type: "bytes32" },
        { name: "voter", type: "address" },
        { name: "support", type: "bool" },
        { name: "deadline", type: "uint64" },
      ],
    },
    primaryType: "VotePermit",
    message: {
      campaignId: communityVotingCampaignIdToBytes32(input.campaignId),
      voter: getAddress(input.walletAddress),
      support: input.choice === "yes",
      deadline,
    },
  });
  return { deadline: deadline.toString(), signature };
}

export async function readOnChainCampaign(
  client: PublicClient,
  contractAddress: string,
  campaignId: string,
) {
  return client.readContract({
    address: getAddress(contractAddress),
    abi: communityVotingAbi,
    functionName: "getCampaign",
    args: [communityVotingCampaignIdToBytes32(campaignId)],
  });
}

export function isCommunityVotingCampaignOpenOnChain(
  campaign: CommunityVotingCampaign,
  onChain: Awaited<ReturnType<typeof readOnChainCampaign>>,
  now = new Date(),
): boolean {
  if (!campaign.startsAt || !campaign.endsAt || !campaign.maxRewardedVotes
    || !campaign.rewardTokenAddress || !campaign.rewardFundingWallet
    || !campaign.rewardAllocationRaw || !campaign.rewardPerVoteRaw) return false;
  try {
    const nowSeconds = BigInt(Math.floor(now.getTime() / 1000));
    const expectedStart = BigInt(Math.floor(campaign.startsAt.getTime() / 1000));
    const expectedEnd = BigInt(Math.floor(campaign.endsAt.getTime() / 1000));
    const expectedAllocation = BigInt(campaign.rewardAllocationRaw);
    const expectedReward = BigInt(campaign.rewardPerVoteRaw);
    return onChain[0]
      && onChain[1]
      && onChain[2] === expectedStart
      && onChain[3] === expectedEnd
      && nowSeconds >= expectedStart
      && nowSeconds < expectedEnd
      && onChain[4] === 0n
      && onChain[5] === campaign.maxRewardedVotes
      && onChain[6] < onChain[5]
      && onChain[9] === 0
      && onChain[10].toLowerCase() === campaign.rewardTokenAddress.toLowerCase()
      && onChain[11].toLowerCase() === campaign.rewardFundingWallet.toLowerCase()
      && onChain[12] === expectedAllocation
      && onChain[13] === expectedReward
      && onChain[15] >= expectedReward;
  } catch {
    return false;
  }
}

function campaignConfigurationMatches(
  values: readonly [boolean, boolean, bigint, bigint, bigint, number, number, number, number, number, Address, Address, bigint, bigint, bigint, bigint],
  campaign: CommunityVotingCampaign,
  startsAt: bigint,
  endsAt: bigint,
  funding: {
    rewardTokenAddress: Address;
    fundingOwnerAddress: Address;
    rewardAllocationRaw: bigint;
    rewardPerVoteRaw: bigint;
  },
): boolean {
  if (!campaign.maxRewardedVotes) return false;
  const [
    exists,
    enabled,
    onChainStartsAt,
    onChainEndsAt,
    closedAt,
    maxRewardedVotes,
    rewardedVotes,
    ,
    ,
    closureReason,
    rewardToken,
    fundingOwner,
    rewardAllocation,
    rewardPerVote,
    rewardPaid,
    remainingReward,
  ] = values;
  return exists
    && enabled
    && onChainStartsAt === startsAt
    && onChainEndsAt === endsAt
    && endsAt - startsAt === BigInt(COMMUNITY_VOTING_DURATION_SECONDS)
    && closedAt === 0n
    && maxRewardedVotes === campaign.maxRewardedVotes
    && rewardedVotes === 0
    && closureReason === 0
    && rewardToken.toLowerCase() === funding.rewardTokenAddress.toLowerCase()
    && fundingOwner.toLowerCase() === funding.fundingOwnerAddress.toLowerCase()
    && rewardAllocation === funding.rewardAllocationRaw
    && rewardPerVote === funding.rewardPerVoteRaw
    && rewardPaid === 0n
    && remainingReward === funding.rewardAllocationRaw;
}

export async function verifyCommunityVotingActivation(input: {
  campaign: CommunityVotingCampaign;
  transactionHash: string;
  client: PublicClient;
  contractAddress: string;
  funding: {
    rewardTokenAddress: Address;
    fundingOwnerAddress: Address;
    rewardAllocationRaw: bigint;
    rewardPerVoteRaw: bigint;
  };
}): Promise<{ startsAt: Date; endsAt: Date }> {
  if (!input.campaign.maxRewardedVotes) {
    throw new HttpError(409, "COMMUNITY_VOTING_REWARD_CONFIGURATION_INCOMPLETE", "Set a positive reward allocation and amount per vote before activation.");
  }
  let receipt;
  try {
    receipt = await input.client.getTransactionReceipt({ hash: input.transactionHash as Hex });
  } catch {
    throw new HttpError(409, "COMMUNITY_VOTING_TRANSACTION_PENDING", "The campaign configuration transaction is not confirmed yet.");
  }
  if (receipt.status !== "success" || receipt.to?.toLowerCase() !== input.contractAddress.toLowerCase()) {
    throw new HttpError(409, "COMMUNITY_VOTING_TRANSACTION_INVALID", "The transaction did not successfully configure the voting contract.");
  }

  const finalized = await input.client.getBlock({ blockTag: "finalized" });
  if (receipt.blockNumber > finalized.number) {
    throw new HttpError(409, "COMMUNITY_VOTING_TRANSACTION_PENDING", "Wait for the Testnet transaction to reach finalized status, then retry.");
  }
  const canonicalBlock = await input.client.getBlock({ blockNumber: receipt.blockNumber });
  if (canonicalBlock.hash !== receipt.blockHash) {
    throw new HttpError(409, "COMMUNITY_VOTING_TRANSACTION_REORGED", "The campaign configuration transaction is not in the finalized chain.");
  }

  const matchingEvent = parseEventLogs({
    abi: communityVotingAbi,
    logs: receipt.logs,
    eventName: "CampaignConfigured",
    strict: false,
  }).find((event) => (
    event.args.campaignId !== undefined
      && event.args.campaignId.toLowerCase() === communityVotingCampaignIdToBytes32(input.campaign.id).toLowerCase()
  ));
  const fundingEvent = parseEventLogs({
    abi: communityVotingAbi,
    logs: receipt.logs,
    eventName: "RewardPoolFunded",
    strict: false,
  }).find((event) => (
    event.args.campaignId !== undefined
      && event.args.campaignId.toLowerCase() === communityVotingCampaignIdToBytes32(input.campaign.id).toLowerCase()
      && event.args.rewardToken?.toLowerCase() === input.funding.rewardTokenAddress.toLowerCase()
      && event.args.fundingOwner?.toLowerCase() === input.funding.fundingOwnerAddress.toLowerCase()
      && event.args.amount === input.funding.rewardAllocationRaw
  ));
  if (!matchingEvent
    || !fundingEvent
    || matchingEvent.args.enabled !== true
    || matchingEvent.args.maxRewardedVotes !== input.campaign.maxRewardedVotes
    || matchingEvent.args.rewardToken?.toLowerCase() !== input.funding.rewardTokenAddress.toLowerCase()
    || matchingEvent.args.fundingOwner?.toLowerCase() !== input.funding.fundingOwnerAddress.toLowerCase()
    || matchingEvent.args.rewardAllocation !== input.funding.rewardAllocationRaw
    || matchingEvent.args.rewardPerVote !== input.funding.rewardPerVoteRaw
    || matchingEvent.args.endsAt === undefined
    || matchingEvent.args.startsAt === undefined
    || matchingEvent.args.endsAt - matchingEvent.args.startsAt !== BigInt(COMMUNITY_VOTING_DURATION_SECONDS)) {
    throw new HttpError(409, "COMMUNITY_VOTING_CAMPAIGN_CONFIG_MISMATCH", "The on-chain activation does not match the approved 72-hour owner-funded payout rules.");
  }

  const activationBlock = await input.client.getBlock({ blockNumber: receipt.blockNumber });
  if (matchingEvent.args.startsAt !== activationBlock.timestamp) {
    throw new HttpError(409, "COMMUNITY_VOTING_ACTIVATION_TIME_MISMATCH", "The voting start time does not match the finalized activation block.");
  }
  const onChain = await readOnChainCampaign(input.client, input.contractAddress, input.campaign.id);
  if (!campaignConfigurationMatches(onChain, input.campaign, matchingEvent.args.startsAt, matchingEvent.args.endsAt, input.funding)) {
    throw new HttpError(409, "COMMUNITY_VOTING_CAMPAIGN_CONFIG_MISMATCH", "The contract does not currently hold the approved 72-hour voting rules.");
  }
  return {
    startsAt: new Date(Number(matchingEvent.args.startsAt) * 1_000),
    endsAt: new Date(Number(matchingEvent.args.endsAt) * 1_000),
  };
}

export async function inspectCommunityVotingTransaction(input: {
  transactionHash: string;
  campaignId: string;
  walletAddress: string;
  contractAddress: string;
  rewardTokenAddress: string;
  rewardAmountRaw: string;
  client: PublicClient;
}): Promise<{
  state: "pending" | "failed" | "confirmed";
  choice: "yes" | "no";
  blockNumber: number | null;
  blockHash: string | null;
  reason: string | null;
  gasPayerAddress: string | null;
  gasUsed: number | null;
  effectiveGasPriceWei: string | null;
  nativeAmountWei: string | null;
  rewardTokenAddress: string | null;
  rewardAmountRaw: string | null;
}> {
  let transaction;
  try {
    transaction = await input.client.getTransaction({ hash: input.transactionHash as Hex });
  } catch {
    throw new HttpError(409, "COMMUNITY_VOTING_TRANSACTION_NOT_FOUND", "The Testnet transaction is not visible to the RPC yet.");
  }
  if (transaction.chainId !== COMMUNITY_VOTING_CHAIN_ID
    || transaction.to?.toLowerCase() !== input.contractAddress.toLowerCase()
    || transaction.from.toLowerCase() !== input.walletAddress.toLowerCase()) {
    throw new HttpError(403, "COMMUNITY_VOTING_TRANSACTION_SENDER_MISMATCH", "The transaction sender or contract does not match the verified voting wallet.");
  }
  let decoded;
  try {
    decoded = decodeFunctionData({ abi: communityVotingAbi, data: transaction.input });
  } catch {
    throw new HttpError(409, "COMMUNITY_VOTING_TRANSACTION_INVALID", "The transaction is not a valid Testnet voting call.");
  }
  if (decoded.functionName !== "castVote") {
    throw new HttpError(409, "COMMUNITY_VOTING_TRANSACTION_INVALID", "The transaction is not a voting contract call.");
  }
  const [chainCampaignId, support] = decoded.args;
  if (chainCampaignId.toLowerCase() !== communityVotingCampaignIdToBytes32(input.campaignId).toLowerCase()) {
    throw new HttpError(409, "COMMUNITY_VOTING_TRANSACTION_INVALID", "The transaction does not match the selected campaign.");
  }
  const choice = support ? "yes" : "no";

  let receipt;
  try {
    receipt = await input.client.getTransactionReceipt({ hash: input.transactionHash as Hex });
  } catch {
    return { state: "pending", choice, blockNumber: null, blockHash: null, reason: null, gasPayerAddress: null, gasUsed: null, effectiveGasPriceWei: null, nativeAmountWei: null, rewardTokenAddress: null, rewardAmountRaw: null };
  }
  const gasUsed = Number(receipt.gasUsed);
  const effectiveGasPriceWei = receipt.effectiveGasPrice.toString();
  const gas = {
    gasPayerAddress: transaction.from,
    gasUsed,
    effectiveGasPriceWei,
    nativeAmountWei: (receipt.gasUsed * receipt.effectiveGasPrice).toString(),
  };
  if (receipt.status !== "success") {
    return { state: "failed", choice, blockNumber: Number(receipt.blockNumber), blockHash: receipt.blockHash, reason: "The Testnet transaction reverted.", rewardTokenAddress: null, rewardAmountRaw: null, ...gas };
  }
  const finalized = await input.client.getBlock({ blockTag: "finalized" });
  if (receipt.blockNumber > finalized.number) {
    return { state: "pending", choice, blockNumber: Number(receipt.blockNumber), blockHash: receipt.blockHash, reason: null, rewardTokenAddress: null, rewardAmountRaw: null, ...gas };
  }
  const canonicalBlock = await input.client.getBlock({ blockNumber: receipt.blockNumber });
  if (canonicalBlock.hash !== receipt.blockHash) {
    return { state: "failed", choice, blockNumber: Number(receipt.blockNumber), blockHash: receipt.blockHash, reason: "The transaction is not in the finalized chain.", rewardTokenAddress: null, rewardAmountRaw: null, ...gas };
  }
  const voteEvent = parseEventLogs({
    abi: communityVotingAbi,
    logs: receipt.logs,
    eventName: "VoteCast",
    strict: false,
  }).find((event) => (
    event.args.campaignId !== undefined
      && event.args.voter !== undefined
      && event.args.campaignId.toLowerCase() === communityVotingCampaignIdToBytes32(input.campaignId).toLowerCase()
      && event.args.voter.toLowerCase() === input.walletAddress.toLowerCase()
      && event.args.support === (choice === "yes")
  ));
  const rewardEvent = parseEventLogs({
    abi: communityVotingAbi,
    logs: receipt.logs,
    eventName: "VoteRewardPaid",
    strict: false,
  }).find((event) => (
    event.args.campaignId !== undefined
      && event.args.voter !== undefined
      && event.args.rewardToken !== undefined
      && event.args.amount !== undefined
      && event.args.campaignId.toLowerCase() === communityVotingCampaignIdToBytes32(input.campaignId).toLowerCase()
      && event.args.voter.toLowerCase() === input.walletAddress.toLowerCase()
      && event.args.rewardToken.toLowerCase() === input.rewardTokenAddress.toLowerCase()
      && event.args.amount === BigInt(input.rewardAmountRaw)
  ));
  return voteEvent && rewardEvent
    ? {
      state: "confirmed",
      choice,
      blockNumber: Number(receipt.blockNumber),
      blockHash: receipt.blockHash,
      reason: null,
      rewardTokenAddress: input.rewardTokenAddress,
      rewardAmountRaw: input.rewardAmountRaw,
      ...gas,
    }
    : {
      state: "failed",
      choice,
      blockNumber: Number(receipt.blockNumber),
      blockHash: receipt.blockHash,
      reason: "The finalized receipt does not contain both the expected vote and exact token-reward events.",
      rewardTokenAddress: null,
      rewardAmountRaw: null,
      ...gas,
    };
}
