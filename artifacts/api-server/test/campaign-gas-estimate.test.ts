import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CampaignGasEstimateUnavailable,
  estimateCampaignGas,
} from "../src/lib/campaign-gas-estimate";

test("gas estimate averages actual sampled receipts and scales maximum claims with hidden buffer", async (t) => {
  const nowSeconds = BigInt(Math.floor(Date.now() / 1_000));
  let receiptRequests = 0;
  t.mock.method(globalThis, "fetch", async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as { method: string; params: unknown[] };
    let result: unknown;
    if (request.method === "eth_chainId") {
      result = "0x1";
    } else if (request.method === "eth_blockNumber") {
      result = "0x18";
    } else if (request.method === "eth_getBlockByNumber") {
      const height = BigInt(String(request.params[0]));
      result = {
        timestamp: `0x${(nowSeconds - (24n - height) * 3_600n).toString(16)}`,
        transactions: ["0xsampled-transaction"],
      };
    } else if (request.method === "eth_getBlockReceipts") {
      receiptRequests += 1;
      result = [{ gasUsed: "0x5208", effectiveGasPrice: "0x3b9aca00" }];
    } else {
      throw new Error(`Unexpected RPC method: ${request.method}`);
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });

  const estimate = await estimateCampaignGas("Ethereum", 2);

  assert.equal(estimate.averageFeePerTransaction, "0.000021");
  assert.equal(estimate.estimatedTransactionCount, 4);
  assert.equal(estimate.totalGasRequirement, "0.0001008");
  assert.equal(estimate.sampledBlockCount, 24);
  assert.equal(estimate.sampledTransactionCount, 24);
  assert.equal(estimate.dataSource, "PublicNode public RPC");
  assert.equal("buffer" in estimate, false);
  assert.equal(receiptRequests, 24);

  const largerTarget = await estimateCampaignGas("Ethereum", 4);
  assert.equal(largerTarget.averageFeePerTransaction, estimate.averageFeePerTransaction);
  assert.equal(largerTarget.estimatedTransactionCount, 8);
  assert.equal(largerTarget.totalGasRequirement, "0.0002016");
  assert.equal(receiptRequests, 24);
});

test("gas estimate refuses unsupported networks instead of inventing a fee", async () => {
  await assert.rejects(
    estimateCampaignGas("Solana", 100),
    (error: unknown) => error instanceof CampaignGasEstimateUnavailable
      && error.code === "GAS_ESTIMATE_NETWORK_UNSUPPORTED"
      && /No fee was estimated/.test(error.message),
  );
});

test("Base gas estimates include sampled L1 fees and require zero or receipt-reported operator fees", async (t) => {
  const nowSeconds = BigInt(Math.floor(Date.now() / 1_000));
  let operatorFeeChecks = 0;
  t.mock.method(globalThis, "fetch", async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as { method: string; params: unknown[] };
    let result: unknown;
    if (request.method === "eth_chainId") result = "0x2105";
    else if (request.method === "eth_blockNumber") result = "0x18";
    else if (request.method === "eth_getBlockByNumber") {
      const height = BigInt(String(request.params[0]));
      result = {
        timestamp: `0x${(nowSeconds - (24n - height) * 3_600n).toString(16)}`,
        transactions: ["0xsampled-base-transaction"],
      };
    } else if (request.method === "eth_getBlockReceipts") {
      result = [{
        gasUsed: "0x5208",
        effectiveGasPrice: "0x3b9aca00",
        l1Fee: `0x${5_000_000_000_000n.toString(16)}`,
      }];
    } else if (request.method === "eth_call") {
      operatorFeeChecks += 1;
      result = "0x0";
    } else {
      throw new Error(`Unexpected RPC method: ${request.method}`);
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });

  const estimate = await estimateCampaignGas("Base", 1);

  assert.equal(estimate.averageFeePerTransaction, "0.000026");
  assert.equal(estimate.totalGasRequirement, "0.0000624");
  assert.equal(operatorFeeChecks, 24);
});

test("Arbitrum gas estimates include L1 calldata gas from sampled receipts", async (t) => {
  const nowSeconds = BigInt(Math.floor(Date.now() / 1_000));
  t.mock.method(globalThis, "fetch", async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as { method: string; params: unknown[] };
    let result: unknown;
    if (request.method === "eth_chainId") result = "0xa4b1";
    else if (request.method === "eth_blockNumber") result = "0x18";
    else if (request.method === "eth_getBlockByNumber") {
      const height = BigInt(String(request.params[0]));
      result = {
        timestamp: `0x${(nowSeconds - (24n - height) * 3_600n).toString(16)}`,
        transactions: ["0xsampled-arbitrum-transaction"],
      };
    } else if (request.method === "eth_getBlockReceipts") {
      result = [{
        gasUsed: "0x5208",
        gasUsedForL1: "0x3e8",
        effectiveGasPrice: "0x77359400",
      }];
    } else {
      throw new Error(`Unexpected RPC method: ${request.method}`);
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });

  const estimate = await estimateCampaignGas("Arbitrum One", 1);

  assert.equal(estimate.averageFeePerTransaction, "0.000044");
  assert.equal(estimate.totalGasRequirement, "0.0001056");
});
