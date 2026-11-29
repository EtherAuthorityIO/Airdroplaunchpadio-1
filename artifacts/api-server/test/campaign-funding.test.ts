import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calculateCampaignFunding,
  classifyCampaignFundingBalance,
  getCampaignFundingAlertTransition,
  tokenAmountDifference,
} from "../src/lib/campaign-funding";
import { campaignFundingStatus } from "../src/routes/project-desk/public";

test("campaign funding calculates configured per-user rewards and the 100,000 / 1,000 capacity example", () => {
  const summary = calculateCampaignFunding({
    tasks: [{ rewardAmount: "700" }],
    referralRewardAmount: "300",
    reservedTaskRewards: [],
    accruedReferralLiabilities: [],
    currentContractTokenBalance: "100000",
  });

  assert.equal(summary.taskRewardAllocationPerParticipant, "700");
  assert.equal(summary.referralRewardAllocationPerParticipant, "300");
  assert.equal(summary.totalFundingRequiredPerParticipant, "1000");
  assert.equal(summary.reservedTokenBalance, "0");
  assert.equal(summary.remainingTokenBalance, "100000");
  assert.equal(summary.totalPossibleEligibleUsers, "100");
});

test("capacity excludes task reservations and accrued referral liabilities", () => {
  const summary = calculateCampaignFunding({
    tasks: [{ rewardAmount: "700" }],
    referralRewardAmount: "300",
    reservedTaskRewards: ["700"],
    accruedReferralLiabilities: ["300"],
    currentContractTokenBalance: "100000",
  });

  assert.equal(summary.reservedTaskRewards, "700");
  assert.equal(summary.accruedReferralLiability, "300");
  assert.equal(summary.reservedTokenBalance, "1000");
  assert.equal(summary.remainingTokenBalance, "99000");
  assert.equal(summary.totalPossibleEligibleUsers, "99");
});

test("funding stays explicitly unavailable without a live contract balance", () => {
  const summary = calculateCampaignFunding({
    tasks: [{ rewardAmount: "0.125" }],
    referralRewardAmount: "0.025",
    reservedTaskRewards: [],
    accruedReferralLiabilities: [],
    currentContractTokenBalance: null,
  });

  assert.equal(summary.totalFundingRequiredPerParticipant, "0.15");
  assert.equal(summary.remainingTokenBalance, null);
  assert.equal(summary.totalPossibleEligibleUsers, null);
});

test("capacity keeps 18-decimal token precision exact", () => {
  const summary = calculateCampaignFunding({
    tasks: [{ rewardAmount: "0.000000000000000001" }],
    referralRewardAmount: "0.000000000000000001",
    reservedTaskRewards: [],
    accruedReferralLiabilities: ["0.000000000000000001"],
    currentContractTokenBalance: "0.000000000000000005",
  });

  assert.equal(summary.totalFundingRequiredPerParticipant, "0.000000000000000002");
  assert.equal(summary.remainingTokenBalance, "0.000000000000000004");
  assert.equal(summary.totalPossibleEligibleUsers, "2");
});

test("balance monitoring uses one full participant allocation as the low threshold", () => {
  assert.equal(classifyCampaignFundingBalance({
    currentContractTokenBalance: "999",
    remainingTokenBalance: "999",
    totalFundingRequiredPerParticipant: "1000",
  }), "low");
  assert.equal(classifyCampaignFundingBalance({
    currentContractTokenBalance: "1000",
    remainingTokenBalance: "1000",
    totalFundingRequiredPerParticipant: "1000",
  }), "connected");
  assert.equal(classifyCampaignFundingBalance({
    currentContractTokenBalance: "1000",
    remainingTokenBalance: "0",
    totalFundingRequiredPerParticipant: "1000",
  }), "exhausted");
  assert.equal(classifyCampaignFundingBalance({
    currentContractTokenBalance: null,
    remainingTokenBalance: null,
    totalFundingRequiredPerParticipant: "1000",
  }), "not_configured");
});

test("balance and gas alerts are sent on transitions and cleared after recovery", () => {
  const lowTransition = getCampaignFundingAlertTransition({
    balanceStatus: "low",
    previousBalanceAlert: "none",
    gasFundingStatus: "required",
    previousGasAlertActive: false,
  });
  assert.equal(lowTransition.shouldAlertBalance, true);
  assert.equal(lowTransition.shouldAlertGas, true);

  const repeatedLow = getCampaignFundingAlertTransition({
    balanceStatus: "low",
    previousBalanceAlert: "low",
    gasFundingStatus: "required",
    previousGasAlertActive: true,
  });
  assert.equal(repeatedLow.shouldAlertBalance, false);
  assert.equal(repeatedLow.shouldAlertGas, false);

  const recovered = getCampaignFundingAlertTransition({
    balanceStatus: "connected",
    previousBalanceAlert: "low",
    gasFundingStatus: "sufficient",
    previousGasAlertActive: true,
  });
  assert.equal(recovered.balanceAlertStatus, "none");
  assert.equal(recovered.gasAlertActive, false);
});

test("funding-exhausted campaigns remain in the completed section after shutdown", () => {
  const futureStart = Date.now() + 60 * 60 * 1000;
  const futureEnd = futureStart + 24 * 60 * 60 * 1000;
  assert.equal(campaignFundingStatus(new Date(), futureStart, futureEnd), "completed");
  assert.equal(campaignFundingStatus(null, futureStart, futureEnd), "upcoming");
});

test("verified deposit totals produce only positive exact token deltas", () => {
  assert.equal(tokenAmountDifference("125.000000000000000001", "100"), "25.000000000000000001");
  assert.equal(tokenAmountDifference("100", "125"), null);
  assert.equal(tokenAmountDifference("100", "100"), null);
});
