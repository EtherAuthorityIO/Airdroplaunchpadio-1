import {
  encodeFunctionData,
  getAddress,
  isAddress,
  type Address,
} from "viem";
import {
  communityVotingTokenAbi,
  COMMUNITY_VOTING_CHAIN_ID,
} from "@workspace/community-voting-contract";
import { HttpError } from "../middlewares/errors";
import { getCommunityVotingReadiness, readOnChainCampaign, requireTestnetClient } from "./community-voting-chain";

export type CommunityVotingFundingStatus =
  | "not_configured"
  | "read_failed"
  | "insufficient_tokens"
  | "insufficient_native_gas"
  | "approval_required"
  | "ready";

export function decimalAmountToBaseUnits(value: string, decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error("The project token must use between 0 and 18 decimal places.");
  }
  const normalized = value.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(normalized);
  if (!match) throw new Error("Enter a valid positive token amount.");
  const fraction = match[2] ?? "";
  if (fraction.length > decimals) throw new Error(`This token accepts at most ${decimals} decimal places.`);
  const units = BigInt(match[1]) * (10n ** BigInt(decimals))
    + BigInt((fraction + "0".repeat(decimals)).slice(0, decimals) || "0");
  if (units <= 0n) throw new Error("The token amount must be greater than zero.");
  return units;
}

export async function inspectCommunityVotingFunding(input: {
  rewardTokenAddress: string | null;
  fundingOwnerAddress: string | null;
  rewardAllocation: string;
  rewardPerVote: string;
}) {
  const normalizedRewardTokenAddress = input.rewardTokenAddress && isAddress(input.rewardTokenAddress)
    ? getAddress(input.rewardTokenAddress)
    : null;
  const empty = {
    rewardTokenAddress: normalizedRewardTokenAddress,
    rewardTokenDecimals: null as number | null,
    rewardAllocationRaw: null as string | null,
    rewardPerVoteRaw: null as string | null,
    rewardTokenBalanceRaw: null as string | null,
    rewardTokenAllowanceRaw: null as string | null,
    votingContractAddress: null as string | null,
    approvalGasEstimateWei: null as string | null,
    fundingStatus: "not_configured" as CommunityVotingFundingStatus,
  };
  if (!normalizedRewardTokenAddress
    || !input.fundingOwnerAddress || !isAddress(input.fundingOwnerAddress)) return empty;
  if (/^0(?:\.0+)?$/.test(input.rewardAllocation.trim()) || /^0(?:\.0+)?$/.test(input.rewardPerVote.trim())) return empty;

  const readiness = await getCommunityVotingReadiness();
  if (!readiness.contractAddress || !readiness.contractCodeVerified || !readiness.contractVersionVerified) {
    return empty;
  }

  try {
    const tokenAddress = normalizedRewardTokenAddress;
    const fundingOwner = getAddress(input.fundingOwnerAddress);
    const contractAddress = getAddress(readiness.contractAddress);
    const client = requireTestnetClient();
    if (await client.getChainId() !== COMMUNITY_VOTING_CHAIN_ID) {
      throw new Error("The configured RPC is not BNB Smart Chain Testnet.");
    }
    const bytecode = await client.getBytecode({ address: tokenAddress });
    if (!bytecode || bytecode === "0x") throw new Error("No project token contract exists at this address on BNB Testnet.");
    const decimals = Number(await client.readContract({
      address: tokenAddress,
      abi: communityVotingTokenAbi,
      functionName: "decimals",
    }));
    const rewardAllocationRaw = decimalAmountToBaseUnits(input.rewardAllocation, decimals);
    const rewardPerVoteRaw = decimalAmountToBaseUnits(input.rewardPerVote, decimals);
    const [balance, allowance] = await Promise.all([
      client.readContract({
        address: tokenAddress,
        abi: communityVotingTokenAbi,
        functionName: "balanceOf",
        args: [fundingOwner],
      }),
      client.readContract({
        address: tokenAddress,
        abi: communityVotingTokenAbi,
        functionName: "allowance",
        args: [fundingOwner, contractAddress],
      }),
    ]);
    const base = {
      rewardTokenAddress: tokenAddress,
      rewardTokenDecimals: decimals,
      rewardAllocationRaw: rewardAllocationRaw.toString(),
      rewardPerVoteRaw: rewardPerVoteRaw.toString(),
      rewardTokenBalanceRaw: balance.toString(),
      rewardTokenAllowanceRaw: allowance.toString(),
      votingContractAddress: contractAddress,
    };
    if (balance < rewardAllocationRaw) {
      return { ...empty, ...base, fundingStatus: "insufficient_tokens" as const };
    }
    if (allowance >= rewardAllocationRaw) {
      return { ...empty, ...base, approvalGasEstimateWei: "0", fundingStatus: "ready" as const };
    }
    const gasPrice = await client.getGasPrice();
    let gasEstimate: bigint;
    try {
      const approvalData = encodeFunctionData({
        abi: communityVotingTokenAbi,
        functionName: "approve",
        args: [contractAddress, rewardAllocationRaw],
      });
      gasEstimate = await client.estimateGas({ account: fundingOwner, to: tokenAddress, data: approvalData });
    } catch {
      if (allowance === 0n) throw new Error("The exact token approval could not be estimated.");
      const resetData = encodeFunctionData({
        abi: communityVotingTokenAbi,
        functionName: "approve",
        args: [contractAddress, 0n],
      });
      gasEstimate = await client.estimateGas({ account: fundingOwner, to: tokenAddress, data: resetData });
    }
    const nativeBalance = await client.getBalance({ address: fundingOwner });
    const approvalGasEstimateWei = (gasEstimate * gasPrice).toString();
    return {
      ...empty,
      ...base,
      approvalGasEstimateWei,
      fundingStatus: nativeBalance < gasEstimate * gasPrice ? "insufficient_native_gas" as const : "approval_required" as const,
    };
  } catch {
    return { ...empty, fundingStatus: "read_failed" as const };
  }
}

export function requireExpectedRewardFunding(input: {
  fundingStatus: CommunityVotingFundingStatus;
  rewardTokenAddress: string | null;
  fundingOwnerAddress: string | null;
  rewardAllocationRaw: string | null;
  rewardPerVoteRaw: string | null;
  rewardTokenDecimals: number | null;
}) {
  if (input.fundingStatus !== "ready" || !input.rewardTokenAddress || !input.fundingOwnerAddress
    || !input.rewardAllocationRaw || !input.rewardPerVoteRaw || input.rewardTokenDecimals === null) {
    throw new HttpError(409, "COMMUNITY_VOTING_REWARD_FUNDING_NOT_READY", "The project owner must verify the Testnet token balance and approve the exact campaign allocation before activation.");
  }
  return {
    rewardTokenAddress: getAddress(input.rewardTokenAddress) as Address,
    fundingOwnerAddress: getAddress(input.fundingOwnerAddress) as Address,
    rewardAllocationRaw: BigInt(input.rewardAllocationRaw),
    rewardPerVoteRaw: BigInt(input.rewardPerVoteRaw),
    rewardTokenDecimals: input.rewardTokenDecimals,
  };
}

export async function readVerifiedCampaignRewardRemainder(input: {
  campaignId: string;
  contractAddress: string | null;
  rewardTokenAddress: string | null;
  fundingOwnerAddress: string | null;
  rewardAllocationRaw: string | null;
  rewardPerVoteRaw: string | null;
}): Promise<string | null> {
  if (!input.contractAddress || !input.rewardTokenAddress || !input.fundingOwnerAddress
    || input.rewardAllocationRaw === null || input.rewardPerVoteRaw === null) return null;
  try {
    const client = requireTestnetClient();
    if (await client.getChainId() !== COMMUNITY_VOTING_CHAIN_ID) return null;
    const campaign = await readOnChainCampaign(client, input.contractAddress, input.campaignId);
    if (!campaign[0]
      || campaign[10].toLowerCase() !== input.rewardTokenAddress.toLowerCase()
      || campaign[11].toLowerCase() !== input.fundingOwnerAddress.toLowerCase()
      || campaign[12] !== BigInt(input.rewardAllocationRaw)
      || campaign[13] !== BigInt(input.rewardPerVoteRaw)) return null;
    return campaign[15].toString();
  } catch {
    return null;
  }
}
