import type { CampaignTaskConfig } from "@workspace/db";
import { sumTokenAmounts } from "./campaign-tasks";

const TOKEN_SCALE = 10n ** 18n;
const TOKEN_AMOUNT_PATTERN = /^\d+(?:\.\d{1,18})?$/;

function tokenUnits(value: string): bigint {
  if (!TOKEN_AMOUNT_PATTERN.test(value)) {
    throw new RangeError("Token amounts must be non-negative with at most 18 decimal places.");
  }
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * TOKEN_SCALE + BigInt(fraction.padEnd(18, "0") || "0");
}

function formatTokenAmount(units: bigint): string {
  const whole = units / TOKEN_SCALE;
  const fraction = (units % TOKEN_SCALE).toString().padStart(18, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export function tokenAmountDifference(current: string, previous: string): string | null {
  const difference = tokenUnits(current) - tokenUnits(previous);
  return difference > 0n ? formatTokenAmount(difference) : null;
}

export function calculateCampaignFunding(input: {
  tasks: readonly Pick<CampaignTaskConfig, "rewardAmount">[];
  referralRewardAmount: string;
  reservedTaskRewards: readonly string[];
  accruedReferralLiabilities: readonly string[];
  currentContractTokenBalance: string | null;
}) {
  const taskRewardAllocationPerParticipant = sumTokenAmounts(input.tasks.map((task) => task.rewardAmount));
  const referralRewardAllocationPerParticipant = input.referralRewardAmount;
  const totalFundingRequiredPerParticipant = sumTokenAmounts([
    taskRewardAllocationPerParticipant,
    referralRewardAllocationPerParticipant,
  ]);
  const reservedTaskRewards = sumTokenAmounts(input.reservedTaskRewards);
  const accruedReferralLiability = sumTokenAmounts(input.accruedReferralLiabilities);
  const reservedTokenBalance = sumTokenAmounts([reservedTaskRewards, accruedReferralLiability]);

  let remainingTokenBalance: string | null = null;
  let totalPossibleEligibleUsers: string | null = null;
  if (input.currentContractTokenBalance !== null) {
    const remainingUnits = tokenUnits(input.currentContractTokenBalance) - tokenUnits(reservedTokenBalance);
    const availableUnits = remainingUnits > 0n ? remainingUnits : 0n;
    remainingTokenBalance = formatTokenAmount(availableUnits);

    const perParticipantUnits = tokenUnits(totalFundingRequiredPerParticipant);
    if (perParticipantUnits > 0n) {
      totalPossibleEligibleUsers = (availableUnits / perParticipantUnits).toString();
    }
  }

  return {
    taskRewardAllocationPerParticipant,
    referralRewardAllocationPerParticipant,
    totalFundingRequiredPerParticipant,
    reservedTaskRewards,
    accruedReferralLiability,
    reservedTokenBalance,
    remainingTokenBalance,
    totalPossibleEligibleUsers,
  };
}

export type CampaignFundingBalanceStatus = "not_configured" | "connected" | "low" | "exhausted" | "read_failed";

export function classifyCampaignFundingBalance(input: {
  currentContractTokenBalance: string | null;
  remainingTokenBalance: string | null;
  totalFundingRequiredPerParticipant: string;
}): CampaignFundingBalanceStatus {
  if (input.currentContractTokenBalance === null) return "not_configured";
  if (input.remainingTokenBalance === null) return "read_failed";

  const remaining = tokenUnits(input.remainingTokenBalance);
  const perParticipant = tokenUnits(input.totalFundingRequiredPerParticipant);
  if (perParticipant === 0n) return "connected";
  if (remaining <= 0n) return "exhausted";
  if (remaining < perParticipant) return "low";
  return "connected";
}

export function getCampaignFundingAlertTransition(input: {
  balanceStatus: CampaignFundingBalanceStatus;
  previousBalanceAlert: "none" | "low" | "exhausted";
  gasFundingStatus: "not_applicable" | "unknown" | "sufficient" | "required";
  previousGasAlertActive: boolean;
}) {
  const balanceAlertStatus = input.balanceStatus === "low" || input.balanceStatus === "exhausted"
    ? input.balanceStatus
    : input.balanceStatus === "connected"
      ? "none"
      : input.previousBalanceAlert;
  const gasAlertActive = input.gasFundingStatus === "required"
    ? true
    : input.gasFundingStatus === "sufficient" || input.gasFundingStatus === "not_applicable"
      ? false
      : input.previousGasAlertActive;

  return {
    balanceAlertStatus,
    gasAlertActive,
    shouldAlertBalance: (input.balanceStatus === "low" || input.balanceStatus === "exhausted")
      && input.previousBalanceAlert !== input.balanceStatus,
    shouldAlertGas: input.gasFundingStatus === "required" && !input.previousGasAlertActive,
  };
}
