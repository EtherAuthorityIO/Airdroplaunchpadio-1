import { test } from "node:test";
import assert from "node:assert/strict";
import { isValidWalletAddress, walletAddressesEqual } from "../src/lib/wallet-address";

test("wallet address validation accepts canonical mainnet address shapes", () => {
  const cases = [
    ["ethereum", "0x000000000000000000000000000000000000dead"],
    ["robinhood", "0x000000000000000000000000000000000000dead"],
    ["hyperliquid", "0x000000000000000000000000000000000000dead"],
    ["solana", "So11111111111111111111111111111111111111112"],
    ["tron", "T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb"],
    ["bitcoin", "bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh"],
    ["stellar", `G${"A".repeat(55)}`],
    ["near-protocol", "wallet-owner.near"],
    ["near-protocol", "a".repeat(64)],
  ] as const;

  for (const [network, address] of cases) {
    assert.equal(isValidWalletAddress(network, address), true, `${network} should accept ${address}`);
  }
});

test("wallet address validation rejects malformed or cross-network address shapes", () => {
  assert.equal(isValidWalletAddress("ethereum", "not-an-address"), false);
  assert.equal(isValidWalletAddress("solana", "0x000000000000000000000000000000000000dead"), false);
  assert.equal(isValidWalletAddress("tron", "T0yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb"), false);
  assert.equal(isValidWalletAddress("bitcoin", "bc1invalid!"), false);
  assert.equal(isValidWalletAddress("stellar", `S${"A".repeat(55)}`), false);
  assert.equal(isValidWalletAddress("near-protocol", "UpperCase.near"), false);
  assert.equal(isValidWalletAddress("unknown-chain", "0x000000000000000000000000000000000000dead"), false);
});

test("wallet address identity is case-insensitive only for EVM and Bitcoin bech32", () => {
  assert.equal(walletAddressesEqual("ethereum", "0xAbCd", "0xabcd"), true);
  assert.equal(walletAddressesEqual("solana", "AbC", "aBc"), false);
  assert.equal(walletAddressesEqual("tron", "TAbc", "Tabc"), false);
  assert.equal(walletAddressesEqual("bitcoin", "bc1abc", "BC1ABC"), true);
  assert.equal(walletAddressesEqual("bitcoin", "1Abc", "1abc"), false);
});
