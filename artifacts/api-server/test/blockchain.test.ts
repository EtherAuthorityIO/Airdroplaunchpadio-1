import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BLOCKCHAIN_NETWORKS,
  BlockchainAdapterUnavailable,
  getBlockchainNetwork,
  registerBlockchainAdapter,
  requireBlockchainAdapter,
} from "../src/lib/blockchain";

test("blockchain catalog contains exactly the 15 approved networks", () => {
  assert.equal(BLOCKCHAIN_NETWORKS.length, 15);
  assert.equal(new Set(BLOCKCHAIN_NETWORKS.map((network) => network.id)).size, 15);
  assert.deepEqual(
    ["TRON", "BNB Smart Chain", "Ethereum", "Avalanche", "Polygon PoS"]
      .every((name) => BLOCKCHAIN_NETWORKS.some((network) => network.name === name)),
    true,
  );
  assert.deepEqual(
    ["Solana", "Base", "Hyperliquid", "Bitcoin", "Arbitrum One", "Robinhood", "Monad", "Ink", "Stellar", "NEAR Protocol"]
      .every((name) => BLOCKCHAIN_NETWORKS.some((network) => network.name === name)),
    true,
  );
  assert.ok(BLOCKCHAIN_NETWORKS.every((network) => network.integrationStatus === "configuration_required"));
  assert.deepEqual(
    Object.fromEntries(BLOCKCHAIN_NETWORKS.filter((network) => network.family === "evm").map((network) => [network.id, network.chainId])),
    {
      ethereum: "1",
      base: "8453",
      "bnb-smart-chain": "56",
      hyperliquid: "999",
      "arbitrum-one": "42161",
      robinhood: "4663",
      monad: "143",
      "polygon-pos": "137",
      ink: "57073",
      avalanche: "43114",
    },
  );
});

test("network aliases resolve to canonical display names", () => {
  assert.equal(getBlockchainNetwork("polygon")?.name, "Polygon PoS");
  assert.equal(getBlockchainNetwork("BSC")?.name, "BNB Smart Chain");
  assert.equal(getBlockchainNetwork("arbitrum")?.name, "Arbitrum One");
  assert.equal(getBlockchainNetwork("NEAR")?.name, "NEAR Protocol");
  assert.equal(getBlockchainNetwork("unsupported-chain"), undefined);
});

test("unconfigured networks cannot report transaction verification", async () => {
  assert.throws(() => requireBlockchainAdapter("Bitcoin"), (error: Error) => {
    assert.ok(error instanceof BlockchainAdapterUnavailable);
    assert.equal((error as BlockchainAdapterUnavailable).code, "BLOCKCHAIN_ADAPTER_NOT_CONFIGURED");
    assert.match(error.message, /No transaction was submitted or verified/);
    return true;
  });
});

test("a network adapter can be registered and safely removed for live integrations", async () => {
  const adapter = {
    networkId: "ethereum" as const,
    readNativeBalance: async () => "0",
    readTokenBalance: async () => "0",
    verifyTransaction: async () => "pending" as const,
    readCampaignFundingMetrics: async () => ({
      totalDepositedTokens: "1000",
      totalAllocatedTokens: "700",
      totalDistributedTokens: "100",
      gasFundingStatus: "sufficient" as const,
    }),
  };
  const unregister = registerBlockchainAdapter(adapter);
  try {
    assert.equal(requireBlockchainAdapter("ethereum"), adapter);
    assert.equal((await adapter.readCampaignFundingMetrics({
      campaignContractAddress: "provided-contract",
      tokenContractAddress: "provided-token",
    })).totalDepositedTokens, "1000");
    assert.throws(() => registerBlockchainAdapter({ ...adapter }), /already registered/);
  } finally {
    unregister();
  }
  assert.throws(() => requireBlockchainAdapter("ethereum"), BlockchainAdapterUnavailable);
});
