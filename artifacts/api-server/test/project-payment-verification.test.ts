import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyEvmProjectPayment } from "../src/lib/project-payment-verification";

const hash = `0x${"a".repeat(64)}`;
const recipient = "0x1111111111111111111111111111111111111111";
const token = "0x2222222222222222222222222222222222222222";
const transferTopic = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

function rpcResponse(result: unknown) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

test("native EVM payment is confirmed only for the exact network, recipient, amount and successful receipt", async (t) => {
  t.mock.method(globalThis, "fetch", async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as { method: string };
    if (request.method === "eth_chainId") return rpcResponse("0x1");
    if (request.method === "eth_getTransactionByHash") {
      return rpcResponse({ to: recipient, value: "0xde0b6b3a7640000", chainId: "0x1" });
    }
    if (request.method === "eth_getTransactionReceipt") return rpcResponse({ status: "0x1", blockNumber: "0x2a", logs: [] });
    throw new Error(`Unexpected RPC method ${request.method}`);
  });

  const result = await verifyEvmProjectPayment({
    networkId: "ethereum",
    assetType: "native",
    tokenContractAddress: null,
    tokenDecimals: 18,
    receivingAddress: recipient,
  }, hash, "1");

  assert.equal(result.status, "confirmed");
  if (result.status === "confirmed") {
    assert.equal(result.details.chainId, 1);
    assert.equal(result.details.blockNumber, 42);
    assert.equal(result.details.transactionHash, hash);
  }
});

test("native EVM payment rejects a mismatched transfer amount", async (t) => {
  t.mock.method(globalThis, "fetch", async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as { method: string };
    if (request.method === "eth_chainId") return rpcResponse("0x1");
    if (request.method === "eth_getTransactionByHash") return rpcResponse({ to: recipient, value: "0x1", chainId: "0x1" });
    if (request.method === "eth_getTransactionReceipt") return rpcResponse({ status: "0x1", blockNumber: "0x2a", logs: [] });
    throw new Error(`Unexpected RPC method ${request.method}`);
  });

  const result = await verifyEvmProjectPayment({
    networkId: "ethereum",
    assetType: "native",
    tokenContractAddress: null,
    tokenDecimals: 18,
    receivingAddress: recipient,
  }, hash, "1");

  assert.equal(result.status, "rejected");
  if (result.status === "rejected") assert.match(result.reason, /amount does not match/);
});

test("ERC-20 payment verifies token contract, token decimals, recipient log, exact amount and receipt status", async (t) => {
  const recipientTopic = `0x${recipient.slice(2).padStart(64, "0")}`;
  t.mock.method(globalThis, "fetch", async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as { method: string };
    if (request.method === "eth_chainId") return rpcResponse("0x2105");
    if (request.method === "eth_getTransactionByHash") return rpcResponse({ to: token, value: "0x0", chainId: "0x2105" });
    if (request.method === "eth_getTransactionReceipt") {
      return rpcResponse({
        status: "0x1",
        blockNumber: "0x2a",
        logs: [{
          address: token,
          topics: [transferTopic, `0x${"3".repeat(64)}`, recipientTopic],
          data: `0x${"0".repeat(58)}2625a0`,
        }],
      });
    }
    if (request.method === "eth_call") return rpcResponse("0x6");
    throw new Error(`Unexpected RPC method ${request.method}`);
  });

  const result = await verifyEvmProjectPayment({
    networkId: "base",
    assetType: "token",
    tokenContractAddress: token,
    tokenDecimals: 6,
    receivingAddress: recipient,
  }, hash, "2.5");

  assert.equal(result.status, "confirmed");
});

test("ERC-20 mint events do not count as a project listing payment", async (t) => {
  const recipientTopic = `0x${recipient.slice(2).padStart(64, "0")}`;
  t.mock.method(globalThis, "fetch", async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as { method: string };
    if (request.method === "eth_chainId") return rpcResponse("0x2105");
    if (request.method === "eth_getTransactionByHash") return rpcResponse({ to: token, value: "0x0", chainId: "0x2105" });
    if (request.method === "eth_getTransactionReceipt") {
      return rpcResponse({
        status: "0x1",
        blockNumber: "0x2a",
        logs: [{
          address: token,
          topics: [transferTopic, `0x${"0".repeat(64)}`, recipientTopic],
          data: `0x${"0".repeat(58)}2625a0`,
        }],
      });
    }
    if (request.method === "eth_call") return rpcResponse("0x6");
    throw new Error(`Unexpected RPC method ${request.method}`);
  });

  const result = await verifyEvmProjectPayment({
    networkId: "base",
    assetType: "token",
    tokenContractAddress: token,
    tokenDecimals: 6,
    receivingAddress: recipient,
  }, hash, "2.5");

  assert.equal(result.status, "rejected");
  if (result.status === "rejected") assert.match(result.reason, /No successful token transfer/);
});

test("unconfigured networks require manual review and a pending EVM transaction stays unconfirmed", async (t) => {
  const unsupported = await verifyEvmProjectPayment({
    networkId: "solana",
    assetType: "native",
    tokenContractAddress: null,
    tokenDecimals: 18,
    receivingAddress: recipient,
  }, "not-an-evm-hash", "1");
  assert.equal(unsupported.status, "manual_review");

  t.mock.method(globalThis, "fetch", async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as { method: string };
    if (request.method === "eth_chainId") return rpcResponse("0x1");
    if (request.method === "eth_getTransactionByHash") return rpcResponse(null);
    throw new Error(`Unexpected RPC method ${request.method}`);
  });
  const pending = await verifyEvmProjectPayment({
    networkId: "ethereum",
    assetType: "native",
    tokenContractAddress: null,
    tokenDecimals: 18,
    receivingAddress: recipient,
  }, hash, "1");
  assert.equal(pending.status, "submitted");
});
